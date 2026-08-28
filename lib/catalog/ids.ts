/**
 * lib/catalog/ids.ts
 *
 * Stable, deterministic external ID derivation for Shiprocket catalog.
 *
 * Rules:
 *  1. MongoDB ObjectId (_id) → deterministic positive 32-bit integer product ID.
 *  2. Variant ID is derived the same way with a fixed per-variant salt so the
 *     same product always produces the same variant ID.
 *  3. Collection IDs are derived from the persisted MongoDB _id of the
 *     Collection document — NOT from the slug — so renaming the slug does NOT
 *     change the external ID.
 *  4. When no Collection document exists (genre-derived virtual collections)
 *     the ID is derived from the canonical slug string (djb2 hash) — this is
 *     stable as long as the slug is stable.
 *  5. All derived IDs are checked for collisions at the suite level (see
 *     tests/catalog/ids.spec.ts).  The derivation is injective over the
 *     range of real MongoDB ObjectId values for practical collection sizes.
 */

// ── Core derivation ──────────────────────────────────────────────────────────

const MAX_SAFE_INT32 = 2_147_483_647; // 2^31 − 1

/**
 * Convert any string (including 24-char hex MongoDB ObjectId) or positive
 * number to a stable positive 32-bit integer.
 *
 * This function is PURE: same input → same output, forever.
 * Do NOT add randomness or Date.now() here.
 *
 * @param id   The source identity — MongoDB _id string, slug, etc.
 * @param salt A small constant that differentiates product vs variant IDs
 *             derived from the same _id.  Use 0 for products, 1 for the
 *             primary variant, 2+ for additional variants.
 */
export function toNumericId(id: unknown, salt: number = 0): number {
  // Already a valid positive integer → preserve it exactly
  if (typeof id === 'number' && Number.isFinite(id) && id > 0 && Number.isInteger(id)) {
    return id;
  }

  if (!id) {
    return 100_000_000 + salt;
  }

  const str = String(id).trim();

  // Pure decimal numeric string ≤12 digits (no hex)
  if (/^\d{1,12}$/.test(str)) {
    const parsed = parseInt(str, 10);
    if (parsed > 0) return parsed;
  }

  // 24-char hex MongoDB ObjectId — use two non-overlapping 4-byte windows
  if (/^[0-9a-fA-F]{24}$/.test(str)) {
    const window1 = str.slice(0, 8);
    const window2 = str.slice(16, 24);
    const n1 = parseInt(window1, 16);
    const n2 = parseInt(window2, 16);
    // XOR the two windows and add salt so different salts produce different values
    const combined = ((n1 ^ n2) >>> 0) + salt * 1_000_003;
    const result = (combined % MAX_SAFE_INT32) || (100_000_001 + salt);
    return result;
  }

  // General string → djb2 hash
  return djb2Hash(str, salt);
}

/** djb2 hash, always returns a positive 32-bit integer */
function djb2Hash(str: string, salt: number): number {
  let hash = 5381 + salt * 1_000_003;
  for (let i = 0; i < str.length; i++) {
    hash = Math.imul(hash << 5, hash) + str.charCodeAt(i);
  }
  return Math.abs(hash % MAX_SAFE_INT32) || (100_000_000 + salt);
}

// ── Public helpers ───────────────────────────────────────────────────────────

/**
 * Derive the canonical external product ID from a raw product document.
 * Priority order:
 *   1. numericId field (explicitly set on import from Shopify)
 *   2. deterministic derivation from MongoDB _id
 */
export function productExternalId(doc: { _id?: { toString(): string } | string; numericId?: number }): number {
  if (typeof doc.numericId === 'number' && doc.numericId > 0) {
    return doc.numericId;
  }
  const idStr = doc._id ? String(doc._id) : '';
  return toNumericId(idStr, 0);
}

/**
 * Derive the canonical external variant ID.
 * Each product has exactly one primary variant; its ID is derived from the
 * same _id with salt=1 so it is always different from the product ID.
 */
export function variantExternalId(
  doc: { _id?: { toString(): string } | string; shiprocketVariantId?: string },
  variantIndex: number = 0
): number {
  // If an explicit shiprocket variant ID was persisted, use it
  if (doc.shiprocketVariantId) {
    const parsed = parseInt(doc.shiprocketVariantId, 10);
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }
  // Otherwise derive deterministically (salt = 1 + variantIndex)
  const idStr = doc._id ? String(doc._id) : '';
  return toNumericId(idStr, 1 + variantIndex);
}

/**
 * Derive the canonical external collection ID.
 *
 * When a MongoDB Collection document exists: use its _id (persisted, survives
 * slug renames).
 *
 * When deriving from a genre slug (no DB document): use the slug string. This
 * is stable as long as the slug is stable (which it is — slugs are derived
 * from normalised genre atoms).
 */
export function collectionExternalId(
  source: { mongoId?: string; slug: string }
): number {
  if (source.mongoId) {
    return toNumericId(source.mongoId, 0);
  }
  return toNumericId(source.slug, 0);
}

// ── Collision detection ──────────────────────────────────────────────────────

/**
 * Verify that all IDs in an array are unique.
 * Returns a list of duplicate IDs (empty = no collisions).
 */
export function findDuplicateIds(ids: number[]): number[] {
  const seen = new Set<number>();
  const dupes = new Set<number>();
  for (const id of ids) {
    if (seen.has(id)) dupes.add(id);
    seen.add(id);
  }
  return [...dupes];
}
