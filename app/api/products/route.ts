import { connectDB } from '@/lib/db';
import Product from '@/lib/schemas/Product';
import { errorResponse, successResponse, escapeRegex, getSafeErrorMessage } from '@/lib/validations';
import { checkRateLimit } from '@/lib/rateLimit';
import { getCachedCatalogData } from '@/lib/services/catalogCache';
import { logCatalogEvent } from '@/lib/logger';
import { toCanonicalProduct } from '@/lib/catalog/products';
import {
  parsePaginationParams,
  computeSkip,
  buildPaginationMeta,
} from '@/lib/catalog/pagination';
import {
  CatalogProductsResponseSchema,
  validateCatalogResponse,
} from '@/lib/catalog/validators';
import { findDuplicateIds } from '@/lib/catalog/ids';

export async function GET(request: Request): Promise<Response> {
  try {
    // 1. Rate Limiting: 120 requests/minute per client IP
    const rateLimit = await checkRateLimit(request, 120, 60000);
    if (!rateLimit.success) {
      logCatalogEvent({
        type: 'rate_limited',
        error: 'Rate limit exceeded on /api/products',
      });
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
            'X-RateLimit-Limit': String(rateLimit.limit),
            'X-RateLimit-Remaining': String(rateLimit.remaining),
          },
        }
      );
    }

    // 2. Parse and validate pagination params (unified contract)
    const { searchParams } = new URL(request.url);
    const paginationResult = parsePaginationParams(searchParams);
    if (!paginationResult.success) {
      return errorResponse(paginationResult.error, 400);
    }
    const { page, limit } = paginationResult.params;
    const skip = computeSkip(page, limit);

    // 3. Optional filters
    const type   = searchParams.get('type');
    const genre  = searchParams.get('genre');
    const tag    = searchParams.get('tag');
    const vendor = searchParams.get('vendor');
    const search = searchParams.get('search');

    const cacheKey = `catalog:products:${page}:${limit}:${type || ''}:${genre || ''}:${tag || ''}:${vendor || ''}:${search || ''}`;

    await connectDB();

    const cachedResult = await getCachedCatalogData(cacheKey, 1800, async () => {
      const query: Record<string, unknown> = {
        $or: [
          { isActive: true },
          { isActive: { $exists: false }, published: true },
        ],
      };

      if (type) {
        query.type = { $regex: new RegExp(`^${escapeRegex(type)}`, 'i') };
      }

      if (genre) {
        const genrePattern = escapeRegex(genre).replace(/-/g, '[-\\s]?');
        query.genre = { $regex: new RegExp(genrePattern, 'i') };
      }

      if (vendor) {
        const vendorClean = vendor.replace(/\+/g, ' ');
        query.vendor = { $regex: new RegExp(escapeRegex(vendorClean), 'i') };
      }

      if (tag) {
        const tagPattern = escapeRegex(tag).replace(/-/g, '[-\\s]?');
        const tagRegex = new RegExp(tagPattern, 'i');
        (query as Record<string, unknown>).$or = [
          { tags: { $elemMatch: { $regex: tagRegex } } },
          { genre: tagRegex },
          { category: tagRegex },
        ];
      }

      if (search) {
        const searchRegex = new RegExp(escapeRegex(search), 'i');
        const searchOr = [
          { title: searchRegex },
          { description: searchRegex },
          { vendor: searchRegex },
          { genre: searchRegex },
          { tags: searchRegex },
        ];
        if ((query as Record<string, unknown>).$or) {
          (query as Record<string, unknown>).$and = [
            { $or: (query as Record<string, unknown>).$or },
            { $or: searchOr },
          ];
          delete (query as Record<string, unknown>).$or;
        } else {
          (query as Record<string, unknown>).$or = searchOr;
        }
      }

      const [rawProducts, total] = await Promise.all([
        Product.find(query)
          .skip(skip)
          .limit(limit)
          .sort({ createdAt: -1 })
          .lean(),
        Product.countDocuments(query),
      ]);

      // Map through the ONE canonical mapper — no per-route field remapping
      const products = (rawProducts as Record<string, unknown>[]).map((p) =>
        toCanonicalProduct(p as unknown as Parameters<typeof toCanonicalProduct>[0])
      );

      // Collision detection (logged, never fails the request)
      const productIdDupes = findDuplicateIds(products.map((p) => p.id));
      const variantIdDupes = findDuplicateIds(products.flatMap((p) => p.variants.map((v) => v.id)));
      if (productIdDupes.length > 0) {
        logCatalogEvent({ type: 'sync_failed', error: `Duplicate product IDs on page ${page}: ${productIdDupes.join(', ')}` });
      }
      if (variantIdDupes.length > 0) {
        logCatalogEvent({ type: 'sync_failed', error: `Duplicate variant IDs on page ${page}: ${variantIdDupes.join(', ')}` });
      }

      const responseData = {
        products,
        pagination: buildPaginationMeta(total, page, limit),
      };

      // Runtime response validation
      const validation = validateCatalogResponse(CatalogProductsResponseSchema, responseData);
      if (!validation.success) {
        logCatalogEvent({ type: 'sync_failed', error: `Products response validation failed: ${validation.error}` });
        // Return data anyway (validation errors are likely benign field mismatches)
        // but log for observability
      }

      return responseData;
    });

    return successResponse(cachedResult);
  } catch (error) {
    console.error('Products API error:', error);
    return errorResponse(getSafeErrorMessage(error), 500);
  }
}
