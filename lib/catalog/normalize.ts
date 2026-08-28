/**
 * lib/catalog/normalize.ts
 *
 * Genre/tag normalization and URL-safe handle generation.
 *
 * Rules:
 *  1. Raw genre strings may be semicolon-delimited composites such as
 *     "book; drama; literature". These are split into atomic terms.
 *  2. Only known atomic genre terms become real collection handles.
 *  3. Handles are always lowercase alphanumeric + hyphens — never raw
 *     semicolons, spaces, apostrophes, or other punctuation.
 *  4. The raw → canonical mapping is persisted so reads and writes use the
 *     same slug regardless of input variation (spaces vs hyphens, etc.).
 */

// ── Known allowed genres ─────────────────────────────────────────────────────
//
// Only these atomic values may become canonical catalog collections.
// Add new entries here as the catalog grows — do NOT expose every raw tag.
//
export const CANONICAL_GENRES = new Set([
  'book',
  'novel',
  'fiction',
  'non-fiction',
  'nonfiction',
  'literature',
  'drama',
  'poetry',
  'biography',
  'autobiography',
  'self-help',
  'romance',
  'thriller',
  'mystery',
  'horror',
  'fantasy',
  'science-fiction',
  'sci-fi',
  'history',
  'philosophy',
  'religion',
  'spirituality',
  'business',
  'economics',
  'politics',
  'social-science',
  'science',
  'technology',
  'art',
  'travel',
  'health',
  'children',
  'young-adult',
  'graphic-novel',
  'comic',
  'short-stories',
  'anthology',
  'classic',
  'contemporary',
  'literary-fiction',
  'narrative-nonfiction',
  'memoir',
  'essay',
]);

// ── Slug/handle utilities ────────────────────────────────────────────────────

/**
 * Convert any string into a URL-safe slug.
 * - Lowercase
 * - Replace spaces and underscores with hyphens
 * - Remove all non-alphanumeric characters except hyphens
 * - Collapse consecutive hyphens
 * - Strip leading/trailing hyphens
 *
 * Examples:
 *   "book; drama; literature" → "book-drama-literature"  (single atomic call won't hit this; see splitGenre)
 *   "Self Help"               → "self-help"
 *   "Sci-Fi & Fantasy"        → "sci-fi-fantasy"
 *   "children's"              → "childrens"
 */
export function toSlug(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/['']/g, '')          // remove apostrophes (before hyphen step)
    .replace(/[^a-z0-9]+/g, '-')  // non-alphanumeric → hyphen
    .replace(/-+/g, '-')           // collapse consecutive hyphens
    .replace(/^-|-$/g, '');        // strip leading/trailing
}

/**
 * Split a potentially semicolon-delimited genre string into
 * normalised atomic slug terms.
 *
 * Examples:
 *   "book; drama; literature" → ["book", "drama", "literature"]
 *   "book"                    → ["book"]
 *   "Self Help"               → ["self-help"]
 *   "Sci-Fi"                  → ["sci-fi"]
 */
export function splitGenre(genre: string): string[] {
  if (!genre || typeof genre !== 'string') return [];
  return genre
    .split(/[;,|]/)
    .map((part) => toSlug(part.trim()))
    .filter((slug) => slug.length > 0);
}

/**
 * Given a raw genre string, return all canonical atomic slugs it contains.
 * Filters out non-canonical terms (typos, test values, unknown categories).
 */
export function canonicalGenreSlugs(genre: string): string[] {
  return splitGenre(genre).filter((slug) => CANONICAL_GENRES.has(slug));
}

/**
 * Human-readable title from a slug.
 * "self-help" → "Self Help"
 * "sci-fi"    → "Sci Fi"
 */
export function slugToTitle(slug: string): string {
  return slug
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * Verify that a handle contains only URL-safe characters (a-z, 0-9, -).
 */
export function isUrlSafeHandle(handle: string): boolean {
  return /^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(handle) || /^[a-z0-9]$/.test(handle);
}

/**
 * Encode a canonical handle for use in a URL path segment.
 * Even though canonical handles should already be URL-safe, this function
 * provides the safe encode call so callers never accidentally concatenate raw
 * strings into URLs.
 */
export function encodeHandle(handle: string): string {
  return encodeURIComponent(handle);
}

/**
 * Decode a URL path segment back to a canonical handle.
 * Does NOT perform any additional transformations — if the handle was
 * canonical before encoding, it is canonical after decoding.
 */
export function decodeHandle(encoded: string): string {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return encoded; // return as-is if malformed
  }
}
