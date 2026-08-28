/**
 * tests/catalog/ids.spec.ts
 *
 * Unit tests for lib/catalog/ids.ts
 *
 * Verifies:
 *  - Stable product/variant ID derivation
 *  - ID collision detection
 *  - Different salts produce different IDs from the same input
 *  - MongoDB ObjectId → deterministic positive integer
 *  - Existing numeric IDs are preserved exactly
 *  - Collection IDs from mongoId vs slug differ by source, not by accident
 */

import { describe, it, expect } from 'vitest';
import {
  toNumericId,
  productExternalId,
  variantExternalId,
  collectionExternalId,
  findDuplicateIds,
} from '../../lib/catalog/ids';

// Sample MongoDB ObjectId hex strings
const OID_A = '507f1f77bcf86cd799439011';
const OID_B = '507f191e810c19729de860ea';
const OID_C = '63f1a8b9c4f3d20012345678';

describe('toNumericId', () => {
  it('preserves a positive integer exactly', () => {
    expect(toNumericId(632910392, 0)).toBe(632910392);
    expect(toNumericId(1, 0)).toBe(1);
  });

  it('returns a positive integer for a MongoDB ObjectId string', () => {
    const id = toNumericId(OID_A, 0);
    expect(id).toBeGreaterThan(0);
    expect(Number.isInteger(id)).toBe(true);
  });

  it('is deterministic — same input always produces same output', () => {
    expect(toNumericId(OID_A, 0)).toBe(toNumericId(OID_A, 0));
    expect(toNumericId(OID_B, 0)).toBe(toNumericId(OID_B, 0));
    expect(toNumericId('some-slug', 0)).toBe(toNumericId('some-slug', 0));
  });

  it('different salts produce different IDs for the same ObjectId', () => {
    const id0 = toNumericId(OID_A, 0);
    const id1 = toNumericId(OID_A, 1);
    const id2 = toNumericId(OID_A, 2);
    expect(id0).not.toBe(id1);
    expect(id0).not.toBe(id2);
    expect(id1).not.toBe(id2);
  });

  it('different ObjectIds produce different IDs (no trivial collision)', () => {
    const a = toNumericId(OID_A, 0);
    const b = toNumericId(OID_B, 0);
    const c = toNumericId(OID_C, 0);
    expect(a).not.toBe(b);
    expect(a).not.toBe(c);
    expect(b).not.toBe(c);
  });

  it('handles null/undefined/empty gracefully', () => {
    expect(toNumericId(null, 0)).toBeGreaterThan(0);
    expect(toNumericId(undefined, 0)).toBeGreaterThan(0);
    expect(toNumericId('', 0)).toBeGreaterThan(0);
  });

  it('stays within 32-bit positive integer range', () => {
    const MAX = 2_147_483_647;
    expect(toNumericId(OID_A, 0)).toBeLessThanOrEqual(MAX);
    expect(toNumericId(OID_B, 1)).toBeLessThanOrEqual(MAX);
    expect(toNumericId('fiction', 0)).toBeLessThanOrEqual(MAX);
  });
});

describe('productExternalId', () => {
  it('prefers numericId when set', () => {
    const doc = { _id: { toString: () => OID_A }, numericId: 999999 };
    expect(productExternalId(doc)).toBe(999999);
  });

  it('falls back to _id derivation when numericId is absent', () => {
    const doc = { _id: { toString: () => OID_A } };
    const id = productExternalId(doc);
    expect(id).toBeGreaterThan(0);
    expect(id).toBe(productExternalId(doc)); // stable
  });
});

describe('variantExternalId', () => {
  it('is different from productExternalId for the same _id', () => {
    const doc = { _id: { toString: () => OID_A } };
    const productId = productExternalId(doc);
    const variantId = variantExternalId(doc, 0);
    expect(variantId).not.toBe(productId);
  });

  it('uses shiprocketVariantId when set', () => {
    const doc = { _id: { toString: () => OID_A }, shiprocketVariantId: '1786909413' };
    expect(variantExternalId(doc, 0)).toBe(1786909413);
  });

  it('is deterministic and stable', () => {
    const doc = { _id: { toString: () => OID_B } };
    expect(variantExternalId(doc, 0)).toBe(variantExternalId(doc, 0));
  });
});

describe('collectionExternalId', () => {
  it('uses mongoId when provided (survives slug changes)', () => {
    const fromMongo = collectionExternalId({ mongoId: OID_A, slug: 'fiction' });
    const fromSlug = collectionExternalId({ slug: 'fiction' });
    // They should be different because the sources differ
    expect(fromMongo).not.toBe(fromSlug);
    // But each is stable
    expect(fromMongo).toBe(collectionExternalId({ mongoId: OID_A, slug: 'fiction' }));
    expect(fromSlug).toBe(collectionExternalId({ slug: 'fiction' }));
  });

  it('different slugs produce different IDs', () => {
    const a = collectionExternalId({ slug: 'fiction' });
    const b = collectionExternalId({ slug: 'drama' });
    expect(a).not.toBe(b);
  });
});

describe('findDuplicateIds', () => {
  it('returns empty array when no duplicates', () => {
    expect(findDuplicateIds([1, 2, 3, 4, 5])).toEqual([]);
  });

  it('returns duplicate IDs', () => {
    const dupes = findDuplicateIds([1, 2, 3, 2, 4, 3]);
    expect(dupes.sort()).toEqual([2, 3]);
  });

  it('handles empty array', () => {
    expect(findDuplicateIds([])).toEqual([]);
  });

  it('detects a single duplicate', () => {
    expect(findDuplicateIds([5, 5])).toEqual([5]);
  });
});
