import { connectDB } from '@/lib/db';
import { errorResponse, successResponse, getSafeErrorMessage } from '@/lib/validations';
import { toCanonicalProduct } from '@/lib/catalog/products';
import { resolveCollection, findProductsForCollection } from '@/lib/catalog/collections';
import {
  parsePaginationParams,
  buildPaginationMeta,
} from '@/lib/catalog/pagination';
import {
  CatalogCollectionProductsResponseSchema,
  validateCatalogResponse,
} from '@/lib/catalog/validators';
import type { RawProductDoc } from '@/lib/catalog/types';
import { logCatalogEvent } from '@/lib/logger';

/**
 * GET /api/products/collection/[handle]
 *
 * Returns products belonging to a specific catalog collection.
 *
 * Route param:
 *   handle  – canonical URL-safe slug for the collection
 *
 * Query params:
 *   page    – 1-based page index (default: 1)
 *   limit   – items per page, max 100 (default: 20)
 *   sort    – "newest" | "price_asc" | "price_desc" (default: "newest")
 *
 * HTTP semantics:
 *   200  – collection found (even if it has zero products)
 *   400  – invalid pagination parameters
 *   404  – collection handle does not map to any known collection
 *   500  – unexpected server/database error
 *
 * IMPORTANT: the 404 decision is made by resolveCollection() BEFORE any
 * product query — a collection with zero products still returns 200.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ handle: string }> }
): Promise<Response> {
  try {
    await connectDB();

    const { handle } = await params;

    // 1. Validate pagination params first (cheap, no DB)
    const { searchParams } = new URL(request.url);
    const paginationResult = parsePaginationParams(searchParams);
    if (!paginationResult.success) {
      return errorResponse(paginationResult.error, 400);
    }
    const { page, limit } = paginationResult.params;

    const sort = searchParams.get('sort') || 'newest';
    const sortOption: Record<string, 1 | -1> =
      sort === 'price_asc' ? { price: 1 } :
        sort === 'price_desc' ? { price: -1 } :
          { createdAt: -1 };

    // 2. Resolve the collection — MUST happen before product query
    //    Returns null if the handle is unknown → 404
    const resolved = await resolveCollection(handle);

    if (!resolved) {
      // Log the failed lookup for observability
      logCatalogEvent({
        type: 'sync_failed',
        error: 'collection_not_found',
        metadata: { handle },
      });
      return new Response(
        JSON.stringify({ error: 'Collection not found', handle }),
        {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    // 3. Query products by canonical collection identity
    const { docs, total } = await findProductsForCollection(resolved, page, limit, sortOption);

    const products = docs.map((doc) => toCanonicalProduct(doc as unknown as RawProductDoc));

    // 4. Build response
    const responseData = {
      collection: {
        id: resolved.id,
        handle: resolved.handle,
        name: resolved.name,
      },
      matchedBy: resolved.matchedBy,
      products,
      pagination: buildPaginationMeta(total, page, limit),
    };

    // 5. Runtime validation
    const validation = validateCatalogResponse(
      CatalogCollectionProductsResponseSchema,
      responseData
    );
    if (!validation.success) {
      logCatalogEvent({
        type: 'sync_failed',
        error: `Collection products response validation failed: ${validation.error}`,
        metadata: { handle: resolved.handle },
      });
    }

    // 6. Structured success log
    logCatalogEvent({
      type: 'sync_success',
      metadata: {
        event: 'shiprocket_catalog_collection_lookup',
        handle: resolved.handle,
        collectionId: resolved.id,
        matchedBy: resolved.matchedBy,
        productCount: total,
        page,
        limit,
      },
    });

    return successResponse(responseData);
  } catch (error) {
    console.error('[/api/products/collection] error:', error);
    return errorResponse(getSafeErrorMessage(error), 500);
  }
}
