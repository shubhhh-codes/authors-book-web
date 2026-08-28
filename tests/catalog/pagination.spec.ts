/**
 * tests/catalog/pagination.spec.ts
 *
 * Unit tests for lib/catalog/pagination.ts
 *
 * Verifies:
 *  - Valid page/limit params parse correctly
 *  - Default values are applied (page=1, limit=20)
 *  - Out-of-range values are rejected with descriptive errors
 *  - computeSkip is correct for 1-based paging
 *  - buildPaginationMeta produces correct page count
 *  - Edge cases: page=1 when total=0, page beyond last page
 */

import { describe, it, expect } from 'vitest';
import {
  parsePaginationParams,
  computeSkip,
  buildPaginationMeta,
} from '../../lib/catalog/pagination';

// Helper: build URLSearchParams from object
function params(obj: Record<string, string>): URLSearchParams {
  return new URLSearchParams(obj);
}

describe('parsePaginationParams', () => {
  it('uses defaults when no params provided', () => {
    const result = parsePaginationParams(params({}));
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.params.page).toBe(1);
    expect(result.params.limit).toBe(20);
  });

  it('parses valid page and limit', () => {
    const result = parsePaginationParams(params({ page: '3', limit: '50' }));
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.params.page).toBe(3);
    expect(result.params.limit).toBe(50);
  });

  it('accepts page=1 and limit=1 (minimum values)', () => {
    const result = parsePaginationParams(params({ page: '1', limit: '1' }));
    expect(result.success).toBe(true);
  });

  it('accepts limit=100 (maximum allowed)', () => {
    const result = parsePaginationParams(params({ limit: '100' }));
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.params.limit).toBe(100);
  });

  it('rejects page=0 (below minimum)', () => {
    const result = parsePaginationParams(params({ page: '0' }));
    expect(result.success).toBe(false);
  });

  it('rejects page=-1 (negative)', () => {
    const result = parsePaginationParams(params({ page: '-1' }));
    expect(result.success).toBe(false);
  });

  it('rejects limit=0 (below minimum)', () => {
    const result = parsePaginationParams(params({ limit: '0' }));
    expect(result.success).toBe(false);
  });

  it('rejects limit=101 (above maximum of 100)', () => {
    const result = parsePaginationParams(params({ limit: '101' }));
    expect(result.success).toBe(false);
  });

  it('rejects non-numeric page', () => {
    const result = parsePaginationParams(params({ page: 'abc' }));
    expect(result.success).toBe(false);
  });

  it('rejects non-numeric limit', () => {
    const result = parsePaginationParams(params({ limit: 'xyz' }));
    expect(result.success).toBe(false);
  });

  it('rejects fractional page', () => {
    const result = parsePaginationParams(params({ page: '1.5' }));
    expect(result.success).toBe(false);
  });

  it('rejects fractional limit', () => {
    const result = parsePaginationParams(params({ limit: '2.7' }));
    expect(result.success).toBe(false);
  });

  it('returns descriptive error message on failure', () => {
    const result = parsePaginationParams(params({ page: '0', limit: '200' }));
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error).toBeTruthy();
    expect(result.error.length).toBeGreaterThan(0);
  });
});

describe('computeSkip', () => {
  it('page 1 → skip 0', () => {
    expect(computeSkip(1, 20)).toBe(0);
  });

  it('page 2 → skip limit', () => {
    expect(computeSkip(2, 20)).toBe(20);
  });

  it('page 3 → skip 2 × limit', () => {
    expect(computeSkip(3, 20)).toBe(40);
  });

  it('page 1 with limit 100 → skip 0', () => {
    expect(computeSkip(1, 100)).toBe(0);
  });

  it('page 5 with limit 1 → skip 4', () => {
    expect(computeSkip(5, 1)).toBe(4);
  });
});

describe('buildPaginationMeta', () => {
  it('total=0 → pages=0', () => {
    const meta = buildPaginationMeta(0, 1, 20);
    expect(meta.total).toBe(0);
    expect(meta.pages).toBe(0);
    expect(meta.page).toBe(1);
    expect(meta.limit).toBe(20);
  });

  it('total=20, limit=20 → pages=1', () => {
    const meta = buildPaginationMeta(20, 1, 20);
    expect(meta.pages).toBe(1);
  });

  it('total=21, limit=20 → pages=2', () => {
    const meta = buildPaginationMeta(21, 1, 20);
    expect(meta.pages).toBe(2);
  });

  it('total=1, limit=20 → pages=1', () => {
    const meta = buildPaginationMeta(1, 1, 20);
    expect(meta.pages).toBe(1);
  });

  it('total=100, limit=10 → pages=10', () => {
    const meta = buildPaginationMeta(100, 1, 10);
    expect(meta.pages).toBe(10);
  });

  it('total=101, limit=10 → pages=11', () => {
    const meta = buildPaginationMeta(101, 1, 10);
    expect(meta.pages).toBe(11);
  });

  it('page value is preserved in output', () => {
    const meta = buildPaginationMeta(50, 3, 10);
    expect(meta.page).toBe(3);
  });

  it('limit value is preserved in output', () => {
    const meta = buildPaginationMeta(50, 1, 7);
    expect(meta.limit).toBe(7);
  });

  it('pages × limit ≥ total for all valid inputs', () => {
    const cases = [
      [0, 1, 20],
      [1, 1, 20],
      [20, 1, 20],
      [21, 1, 20],
      [100, 2, 10],
      [99, 1, 50],
    ] as const;

    for (const [total, page, limit] of cases) {
      const meta = buildPaginationMeta(total, page, limit);
      expect(meta.pages * meta.limit).toBeGreaterThanOrEqual(total);
    }
  });
});
