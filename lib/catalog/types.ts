/**
 * lib/catalog/types.ts
 *
 * Canonical Shiprocket catalog types.
 * These are the ONE source of truth for every catalog API endpoint.
 * All three public routes (/api/products, /api/collections,
 * /api/products/collection/[handle]) must produce data that conforms
 * to these shapes — they must NOT define their own parallel shapes.
 */

// ── Canonical product / variant / collection ────────────────────────────────

/** One variant of a book product as exposed to Shiprocket */
export interface CatalogVariant {
  /** Stable positive integer — derived once from DB _id, never regenerated */
  id: number;
  title: string;
  /** Formatted as "199.00" */
  price: string;
  sku: string;
  quantity: number;
  updated_at: string;
  image: { src: string };
  weight: number;
}

/** One product as exposed to Shiprocket */
export interface CatalogProduct {
  /** Stable positive integer — derived once from DB _id, never regenerated */
  id: number;
  title: string;
  /** Parser-sanitized HTML — never raw browser/search DOM */
  body_html: string;
  /** Same content as body_html — kept for backward compat with some Shiprocket payloads */
  description: string;
  vendor: string;
  product_type: string;
  updated_at: string;
  status: 'active' | 'draft';
  handle: string;
  sku: string;
  price: number;
  compareAtPrice?: number;
  inventory: { quantity: number; policy: string };
  tags: string[];
  variants: CatalogVariant[];
  image: { src: string };
  images: Array<{ url: string; src: string; alt: string; position: number }>;
  genre: string;
  category: string;
  type: string;
  seoTitle: string;
  seoDescription: string;
  language: string;
  color: string;
  material: string;
  bookmarkShape: string;
  targetAudience: string;
  /** Internal source field — NEVER exposed in API response */
  _rawBodyHtml?: string;
}

/** One canonical collection as exposed to Shiprocket */
export interface CatalogCollection {
  /**
   * Stable identifier.
   * When backed by a MongoDB Collection document, this is a deterministic
   * numeric ID derived from the document's _id — NOT re-derived from the slug.
   * When synthesised from genre (no Collection document exists), this is a
   * deterministic hash of the canonical slug.
   */
  id: number;
  handle: string;
  name: string;
  title: string;
  body_html: string;
  image: { src: string };
  type: 'books' | 'bookmarks' | 'authors' | 'genre';
  /** Storefront browse URL */
  href: string;
  /**
   * The canonical Shiprocket catalog URL for this collection's products.
   * Must use encodeURIComponent(handle) — never raw string concatenation.
   */
  apiUrl: string;
}

// ── Paginated response envelopes ────────────────────────────────────────────

export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  pages: number;
}

export interface CatalogProductsResponse {
  products: CatalogProduct[];
  pagination: PaginationMeta;
}

export interface CatalogCollectionsResponse {
  collections: CatalogCollection[];
  meta: {
    total: number;
  };
}

export interface CatalogCollectionProductsResponse {
  /** The resolved canonical collection — Shiprocket can use this to verify round-trip identity */
  collection: {
    id: number;
    handle: string;
    name: string;
  };
  matchedBy: 'slug' | 'genre' | 'tag' | 'vendor';
  products: CatalogProduct[];
  pagination: PaginationMeta;
}

// ── Raw DB record shape ─────────────────────────────────────────────────────

/** Mongoose lean() document from the Product collection */
export interface RawProductDoc {
  _id: { toString(): string };
  numericId?: number;
  handle?: string;
  title?: string;
  description?: string;
  vendor?: string;
  category?: string;
  type?: string;
  tags?: string[];
  published?: boolean;
  isActive?: boolean;
  sku?: string;
  weight?: number;
  price?: number;
  compareAtPrice?: number;
  inventory?: { quantity?: number; policy?: string };
  images?: Array<{ url?: string; src?: string; alt?: string; position?: number }>;
  seoTitle?: string;
  seoDescription?: string;
  bookmarkShape?: string;
  color?: string;
  material?: string;
  targetAudience?: string;
  genre?: string;
  language?: string;
  shiprocketVariantId?: string;
  updatedAt?: Date | string;
  createdAt?: Date | string;
  dimensions?: { weight?: number };
}
