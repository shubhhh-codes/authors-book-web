/**
 * lib/catalog/pagination.ts
 *
 * Shared pagination utilities for all catalog endpoints.
 *
 * Contract (applies to /api/products, /api/collections,
 * and /api/products/collection/[handle]):
 *
 *   page     1-based integer, minimum 1, default 1
 *   limit    1–100 inclusive, default 20
 *   skip     (page - 1) * limit
 *   pages    Math.ceil(total / limit) — 0 when total = 0
 *   total    count of matching records, stable during a paginated traversal
 *
 * A request for a page beyond the last page returns:
 *   { products: [], pagination: { total, page, limit, pages } }
 * with HTTP 200 — it is NOT an error.
 *
 * Invalid (non-integer, < 1, > 100) page/limit values → HTTP 400.
 */

import type { PaginationMeta } from './types';
import { CatalogPaginationQuerySchema, type CatalogPaginationQuery } from './validators';

// ── Parse + validate pagination query params ─────────────────────────────────

/**
 * Parse and validate pagination params from a URLSearchParams object.
 *
 * Returns { success: true, params } or { success: false, error }.
 *
 * On success the returned params are guaranteed to be within the contract
 * bounds (page ≥ 1, 1 ≤ limit ≤ 100).
 */
export function parsePaginationParams(
  searchParams: URLSearchParams
): { success: true; params: CatalogPaginationQuery } | { success: false; error: string } {
  const raw = {
    page: searchParams.get('page') ?? '1',
    limit: searchParams.get('limit') ?? '20',
  };

  const result = CatalogPaginationQuerySchema.safeParse(raw);
  if (!result.success) {
    const message = result.error.errors
      .map((e) => `${e.path.join('.')}: ${e.message}`)
      .join('; ');
    return { success: false, error: `Invalid pagination parameters: ${message}` };
  }

  return { success: true, params: result.data };
}

/**
 * Compute the MongoDB skip value from 1-based page and limit.
 */
export function computeSkip(page: number, limit: number): number {
  return (page - 1) * limit;
}

/**
 * Build the PaginationMeta object for an API response.
 */
export function buildPaginationMeta(
  total: number,
  page: number,
  limit: number
): PaginationMeta {
  return {
    total,
    page,
    limit,
    pages: total === 0 ? 0 : Math.ceil(total / limit),
  };
}
