/**
 * lib/catalog/validators.ts
 *
 * Zod runtime response schemas for all three Shiprocket catalog endpoints.
 *
 * These schemas are the enforcement layer: if the internal catalog mapper
 * produces data that does not conform, we fail with 500 rather than returning
 * malformed JSON with HTTP 200.
 *
 * Usage:
 *   import { CatalogProductsResponseSchema } from '@/lib/catalog/validators';
 *   const validated = CatalogProductsResponseSchema.parse(data); // throws on invalid
 */

import { z } from 'zod';

// ── Primitive building blocks ────────────────────────────────────────────────

/** Price is always formatted as "199.00" — a decimal string */
const PriceString = z.string().regex(/^\d+\.\d{2}$/, {
  message: 'Price must be formatted as "199.00"',
});

const PositiveInt = z.number().int().positive();

const NonNegativeInt = z.number().int().nonnegative();

// ── Variant ──────────────────────────────────────────────────────────────────

export const CatalogVariantSchema = z.object({
  id: PositiveInt,
  title: z.string().min(1),
  price: PriceString,
  sku: z.string(),
  quantity: NonNegativeInt,
  updated_at: z.string().min(1),
  image: z.object({ src: z.string() }),
  weight: z.number().nonnegative(),
});

export type ValidatedCatalogVariant = z.infer<typeof CatalogVariantSchema>;

// ── Product ──────────────────────────────────────────────────────────────────

export const CatalogProductSchema = z.object({
  id: PositiveInt,
  title: z.string().min(1),
  body_html: z.string(),
  description: z.string(),
  vendor: z.string(),
  product_type: z.string(),
  updated_at: z.string().min(1),
  status: z.enum(['active', 'draft']),
  handle: z.string(),
  sku: z.string(),
  price: z.number().nonnegative(),
  compareAtPrice: z.number().optional(),
  inventory: z.object({
    quantity: NonNegativeInt,
    policy: z.string(),
  }),
  tags: z.array(z.string()),
  variants: z.array(CatalogVariantSchema).min(1, 'Product must have at least one variant'),
  image: z.object({ src: z.string() }),
  images: z.array(
    z.object({
      url: z.string(),
      src: z.string(),
      alt: z.string(),
      position: z.number().int().positive(),
    })
  ),
  genre: z.string(),
  category: z.string(),
  type: z.string(),
  seoTitle: z.string(),
  seoDescription: z.string(),
  language: z.string(),
  color: z.string(),
  material: z.string(),
  bookmarkShape: z.string(),
  targetAudience: z.string(),
});

export type ValidatedCatalogProduct = z.infer<typeof CatalogProductSchema>;

// ── Pagination ────────────────────────────────────────────────────────────────

export const PaginationMetaSchema = z.object({
  total: NonNegativeInt,
  page: PositiveInt,
  limit: PositiveInt,
  pages: NonNegativeInt,
});

// ── Products response ─────────────────────────────────────────────────────────

export const CatalogProductsResponseSchema = z.object({
  products: z.array(CatalogProductSchema),
  pagination: PaginationMetaSchema,
});

// ── Collection ────────────────────────────────────────────────────────────────

export const CatalogCollectionSchema = z.object({
  id: PositiveInt,
  handle: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, {
    message: 'Collection handle must be URL-safe (lowercase alphanumeric + hyphens)',
  }),
  name: z.string().min(1),
  title: z.string().min(1),
  body_html: z.string(),
  image: z.object({ src: z.string() }),
  type: z.enum(['books', 'bookmarks', 'authors', 'genre']),
  href: z.string(),
  apiUrl: z.string().min(1),
});

export type ValidatedCatalogCollection = z.infer<typeof CatalogCollectionSchema>;

// ── Collections response ──────────────────────────────────────────────────────

export const CatalogCollectionsResponseSchema = z.object({
  collections: z.array(CatalogCollectionSchema),
  meta: z.object({
    total: NonNegativeInt,
  }),
});

// ── Collection-products response ──────────────────────────────────────────────

export const CatalogCollectionProductsResponseSchema = z.object({
  collection: z.object({
    id: PositiveInt,
    handle: z.string(),
    name: z.string(),
  }),
  matchedBy: z.enum(['slug', 'genre', 'tag', 'vendor']),
  products: z.array(CatalogProductSchema),
  pagination: PaginationMetaSchema,
});

// ── Pagination query params ───────────────────────────────────────────────────

/**
 * Unified pagination contract for ALL catalog endpoints.
 *
 * Defaults:   page=1, limit=20
 * Max limit:  100
 * Min limit:  1
 * Page index: 1-based
 */
export const CatalogPaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type CatalogPaginationQuery = z.infer<typeof CatalogPaginationQuerySchema>;

// ── Helper ────────────────────────────────────────────────────────────────────

/**
 * Attempt to parse and validate the data against the given schema.
 * On failure, returns { success: false, error } rather than throwing,
 * so callers can decide how to handle it (e.g., 500 vs logged warning).
 */
export function validateCatalogResponse<T>(
  schema: z.ZodType<T>,
  data: unknown
): { success: true; data: T } | { success: false; error: string } {
  const result = schema.safeParse(data);
  if (result.success) {
    return { success: true, data: result.data };
  }
  const message = result.error.errors
    .map((e) => `${e.path.join('.')}: ${e.message}`)
    .join('; ');
  return { success: false, error: message };
}
