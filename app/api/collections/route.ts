import { connectDB } from '@/lib/db';
import { errorResponse, successResponse, getSafeErrorMessage } from '@/lib/validations';
import { checkRateLimit } from '@/lib/rateLimit';
import { getCachedCatalogData } from '@/lib/services/catalogCache';
import { buildVirtualGenreCollections, buildDbBackedCollections } from '@/lib/catalog/collections';
import {
  CatalogCollectionsResponseSchema,
  validateCatalogResponse,
} from '@/lib/catalog/validators';
import { findDuplicateIds } from '@/lib/catalog/ids';
import { logCatalogEvent } from '@/lib/logger';

/**
 * GET /api/collections
 *
 * Returns catalog collections for Shiprocket.
 *
 * Design:
 *  - DB-backed collections (from the Collection model) are returned first
 *    with IDs derived from their MongoDB _id — stable across slug changes.
 *  - Virtual genre-derived collections are derived from canonical genre atoms
 *    in the CANONICAL_GENRES allowlist only.
 *  - Vendor/raw tag combinations are NOT exposed as collections — they are
 *    storefront-only concerns, not Shiprocket catalog entities.
 *
 * Query params:
 *   type  – filter to "books" | "genre" (default: all)
 */
export async function GET(request: Request): Promise<Response> {
  try {
    const rateLimit = await checkRateLimit(request, 120, 60000);
    if (!rateLimit.success) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Rate limit exceeded. Please try again shortly.',
          retryAfter: rateLimit.reset,
        }),
        {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'Retry-After': String(rateLimit.reset),
          },
        }
      );
    }

    await connectDB();

    const { searchParams } = new URL(request.url);
    const typeFilter = searchParams.get('type') || '';

    const cacheKey = `catalog:collections:v2:${typeFilter}`;

    const cachedCollections = await getCachedCatalogData(cacheKey, 3600, async () => {
      // DB-backed collections first (stable MongoDB-backed IDs)
      const dbCollections = await buildDbBackedCollections();

      // Virtual genre-derived collections (canonical genres only)
      const genreCollections = await buildVirtualGenreCollections();

      // Merge: DB-backed entries take precedence over virtual genre entries
      // for the same slug (avoid duplicates when a genre has been promoted to DB)
      const dbHandles = new Set(dbCollections.map((c) => c.handle));
      const dedupedGenreCollections = genreCollections.filter(
        (c) => !dbHandles.has(c.handle)
      );

      let collections = [...dbCollections, ...dedupedGenreCollections];

      // Apply type filter
      if (typeFilter === 'books') {
        collections = collections.filter((c) => c.type === 'books');
      } else if (typeFilter === 'genre') {
        collections = collections.filter((c) => c.type === 'genre');
      }

      // Collision detection
      const collectionIdDupes = findDuplicateIds(collections.map((c) => c.id));
      if (collectionIdDupes.length > 0) {
        logCatalogEvent({
          type: 'sync_failed',
          error: `Duplicate collection IDs detected: ${collectionIdDupes.join(', ')}`,
        });
      }

      const handleDupes = (() => {
        const seen = new Set<string>();
        const dupes: string[] = [];
        for (const c of collections) {
          if (seen.has(c.handle)) dupes.push(c.handle);
          seen.add(c.handle);
        }
        return dupes;
      })();
      if (handleDupes.length > 0) {
        logCatalogEvent({
          type: 'sync_failed',
          error: `Duplicate collection handles detected: ${handleDupes.join(', ')}`,
        });
      }

      const responseData = {
        collections,
        meta: { total: collections.length },
      };

      // Runtime validation
      const validation = validateCatalogResponse(CatalogCollectionsResponseSchema, responseData);
      if (!validation.success) {
        logCatalogEvent({
          type: 'sync_failed',
          error: `Collections response validation failed: ${validation.error}`,
        });
      }

      return responseData;
    });

    return successResponse(cachedCollections);
  } catch (error) {
    console.error('[/api/collections] error:', error);
    return errorResponse(getSafeErrorMessage(error), 500);
  }
}
