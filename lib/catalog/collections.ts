/**
 * lib/catalog/collections.ts
 *
 * Canonical collection resolution for the Shiprocket catalog.
 *
 * Architecture:
 *
 *   request handle
 *       ↓
 *   resolveCollection(handle)
 *       ↓
 *   1. Look up MongoDB Collection document by slug — stable ID from _id
 *   2. If not found: look up in virtual genre-derived collections
 *   3. If still not found: return null → caller issues 404
 *       ↓
 *   ResolvedCollection (with canonical ID, handle, type, matchedBy)
 *       ↓
 *   findProductsForCollection(collection) — queries by correct field
 *
 * Collection ID stability guarantees:
 *   - DB-backed collections: ID derived from MongoDB ObjectId _id — SURVIVES slug renames
 *   - Genre-derived virtual collections: ID derived from canonical slug string (djb2)
 *     — stable as long as the genre term is in the CANONICAL_GENRES allowlist
 *
 * Only canonical genres from CANONICAL_GENRES allowlist become virtual collections.
 * Vendor/raw tag combinations are NOT exposed as collections.
 */

import Product from '@/lib/schemas/Product';
import { Collection } from '@/lib/schemas/Collection';
import { collectionExternalId } from './ids';
import { toSlug, slugToTitle, canonicalGenreSlugs, encodeHandle, isUrlSafeHandle } from './normalize';
import type { CatalogCollection } from './types';

// ── Resolved collection descriptor ──────────────────────────────────────────

export interface ResolvedCollection {
  id: number;
  handle: string;
  name: string;
  /** 'slug' = backed by MongoDB Collection doc; 'genre' = virtual from product genres */
  matchedBy: 'slug' | 'genre';
  /** The MongoDB _id string if backed by a Collection document */
  mongoId?: string;
}

// ── Collection resolution ────────────────────────────────────────────────────

/**
 * Resolve a canonical collection from a URL handle.
 *
 * Resolution order:
 *  1. Exact slug match in MongoDB Collection collection
 *  2. Canonical genre slug match (from CANONICAL_GENRES) — virtual collection
 *
 * Returns null if the handle does not map to any known collection.
 * The caller MUST return 404 when this returns null.
 *
 * IMPORTANT: this function does NOT test product count.
 *   A collection with zero products is still a valid collection → 200.
 *   An unknown handle → null → 404.
 */
export async function resolveCollection(handle: string): Promise<ResolvedCollection | null> {
  if (!handle || typeof handle !== 'string') return null;

  // Decode and canonicalise the handle
  let decoded: string;
  try {
    decoded = decodeURIComponent(handle);
  } catch {
    decoded = handle;
  }
  const canonical = toSlug(decoded);
  if (!canonical) return null;

  // 1. Look up in MongoDB Collection model (DB-backed, persisted ID)
  try {
    const dbCollection = await Collection.findOne({ slug: canonical }).lean().exec();
    if (dbCollection) {
      return {
        id: collectionExternalId({ mongoId: String(dbCollection._id), slug: canonical }),
        handle: canonical,
        name: dbCollection.name,
        matchedBy: 'slug',
        mongoId: String(dbCollection._id),
      };
    }
  } catch {
    // Collection model query failure — fall through to virtual collections
  }

  // 2. Virtual genre-derived collection — only for canonical genres
  if (canonicalGenreSlugs(canonical).includes(canonical)) {
    return {
      id: collectionExternalId({ slug: canonical }),
      handle: canonical,
      name: slugToTitle(canonical),
      matchedBy: 'genre',
    };
  }

  return null;
}

// ── Product query by resolved collection ─────────────────────────────────────

export interface ProductQueryResult {
  docs: Record<string, unknown>[];
  total: number;
}

/**
 * Find products belonging to a resolved collection.
 * Uses canonical collection identity — never raw handle string matching.
 */
export async function findProductsForCollection(
  collection: ResolvedCollection,
  page: number,
  limit: number,
  sortOption: Record<string, 1 | -1> = { createdAt: -1 }
): Promise<ProductQueryResult> {
  const skip = (page - 1) * limit;
  const baseFilter = {
    $or: [
      { isActive: true },
      { isActive: { $exists: false }, published: true },
    ],
  };

  let filter: Record<string, unknown>;

  if (collection.matchedBy === 'slug' && collection.mongoId) {
    // DB-backed: query by collectionId reference
    filter = { ...baseFilter, collectionId: collection.mongoId };
  } else {
    // Genre-derived virtual collection: match by genre field
    // The handle IS the canonical slug (e.g. "literature") — we match the genre
    // field for all products that contain this atomic genre term.
    // We use a word-boundary-aware regex so "literature" doesn't match "preliterature".
    const genreRegex = new RegExp(`(^|;|,)\\s*${escapeRegex(collection.handle)}\\s*($|;|,)`, 'i');
    filter = { ...baseFilter, genre: { $regex: genreRegex } };
  }

  const [docs, total] = await Promise.all([
    Product.find(filter).skip(skip).limit(limit).sort(sortOption).lean(),
    Product.countDocuments(filter),
  ]);

  return { docs: docs as Record<string, unknown>[], total };
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ── Build all collections from genres ────────────────────────────────────────

/**
 * Derive the set of virtual catalog collections from all distinct genre values
 * in the Product collection, filtered to canonical genres only.
 *
 * These are the ONLY collections exposed as virtual genre collections.
 * Vendor/tag combinations are NOT exposed here.
 *
 * DB-backed Collection documents (from the Collection model) take precedence
 * and are merged in by the route layer.
 */
export async function buildVirtualGenreCollections(baseUrl: string = ''): Promise<CatalogCollection[]> {
  const rawGenres: string[] = await Product.distinct('genre', {
    $or: [
      { isActive: true },
      { isActive: { $exists: false }, published: true },
    ],
    genre: { $nin: [null, ''] },
  });

  // Collect unique canonical genre slugs from all raw genre strings
  const seen = new Set<string>();
  const collections: CatalogCollection[] = [];

  for (const raw of rawGenres) {
    const slugs = canonicalGenreSlugs(raw);
    for (const slug of slugs) {
      if (seen.has(slug)) continue;
      seen.add(slug);

      if (!isUrlSafeHandle(slug)) continue;

      const id = collectionExternalId({ slug });
      const title = slugToTitle(slug);

      collections.push({
        id,
        handle: slug,
        name: title,
        title,
        body_html: `<p>Curated books in ${title}</p>`,
        image: { src: '' },
        type: 'genre',
        href: `/shop?genre=${encodeURIComponent(slug)}`,
        apiUrl: `/api/products/collection/${encodeHandle(slug)}`,
      });
    }
  }

  return collections;
}

/**
 * Build DB-backed collections from the MongoDB Collection model.
 * These have stable IDs derived from their MongoDB _id.
 */
export async function buildDbBackedCollections(baseUrl: string = ''): Promise<CatalogCollection[]> {
  const dbCollections = await Collection.find({ isActive: true })
    .sort({ createdAt: -1 })
    .lean()
    .exec();

  return dbCollections.map((col) => {
    const slug = toSlug(col.slug || col.name);
    const id = collectionExternalId({ mongoId: String(col._id), slug });
    const title = col.name;

    return {
      id,
      handle: slug,
      name: title,
      title,
      body_html: col.description ? `<p>${col.description}</p>` : `<p>${title}</p>`,
      image: { src: col.image || '' },
      type: 'books' as const,
      href: `/shop?genre=${encodeURIComponent(slug)}`,
      apiUrl: `/api/products/collection/${encodeHandle(slug)}`,
    };
  });
}
