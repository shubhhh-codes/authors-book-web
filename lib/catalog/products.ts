/**
 * lib/catalog/products.ts
 *
 * Canonical product mapper — converts a MongoDB Product document into a
 * CatalogProduct that conforms to the Shiprocket catalog contract.
 *
 * This is the ONE place where:
 *  - product external ID is derived   (productExternalId)
 *  - variant external ID is derived   (variantExternalId)
 *  - body_html is sanitized           (sanitizeCatalogHtml)
 *  - all fields are normalised
 *
 * All three public routes (/api/products, /api/collections,
 * /api/products/collection/[handle]) must call toCanonicalProduct() rather
 * than doing their own field mapping.
 */

import type { CatalogProduct, CatalogVariant, RawProductDoc } from './types';
import { productExternalId, variantExternalId } from './ids';
import { sanitizeCatalogHtml } from './html-sanitize';

// ── Main mapper ──────────────────────────────────────────────────────────────

/**
 * Convert a raw MongoDB lean() document to a canonical CatalogProduct.
 *
 * @param doc  The raw Mongoose lean document
 * @returns    A fully normalised CatalogProduct — safe to return to Shiprocket
 */
export function toCanonicalProduct(doc: RawProductDoc): CatalogProduct {
  const productId = productExternalId({ _id: doc._id, numericId: doc.numericId });
  const variantId = variantExternalId({ _id: doc._id, shiprocketVariantId: doc.shiprocketVariantId }, 0);

  // Timestamps
  const rawTime = doc.updatedAt ?? doc.createdAt ?? new Date().toISOString();
  const updatedAt = typeof rawTime === 'string' ? rawTime : new Date(rawTime).toISOString();

  // Images
  const firstImageSrc =
    (doc.images && doc.images[0]?.url) ||
    (doc.images && doc.images[0]?.src) ||
    '';

  const images = (doc.images || []).map((img, idx) => ({
    url: img.url || img.src || '',
    src: img.url || img.src || '',
    alt: img.alt || doc.title || '',
    position: img.position ?? idx + 1,
  }));

  // Price
  const priceNum =
    typeof doc.price === 'number'
      ? doc.price
      : parseFloat(String(doc.price ?? '0'));
  const formattedPrice = isNaN(priceNum) ? '0.00' : priceNum.toFixed(2);

  // HTML sanitization — applied here so every endpoint benefits
  const rawDescription = (doc.description ?? '').trim();

  // Wrap plain text in <p> if it doesn't start with an HTML tag
  const rawHtml = rawDescription
    ? rawDescription.startsWith('<')
      ? rawDescription
      : `<p>${rawDescription}</p>`
    : '';
  const sanitizedHtml = sanitizeCatalogHtml(rawHtml);

  // Weight
  const weight =
    typeof doc.weight === 'number'
      ? doc.weight
      : (doc.dimensions?.weight ?? 0.3);

  // Inventory
  const inventoryQuantity = doc.inventory?.quantity ?? 10;
  const inventoryPolicy = doc.inventory?.policy ?? 'deny';

  // SKU
  const sku = doc.sku || `SKU-${variantId}`;

  // Tags
  const tags = Array.isArray(doc.tags)
    ? doc.tags
    : typeof doc.tags === 'string'
    ? (doc.tags as string).split(',').map((t: string) => t.trim()).filter(Boolean)
    : [];

  // Canonical variant
  const variant: CatalogVariant = {
    id: variantId,
    title: doc.title || 'Default',
    price: formattedPrice,
    quantity: inventoryQuantity,
    sku,
    updated_at: updatedAt,
    image: { src: firstImageSrc },
    weight,
  };

  return {
    id: productId,
    title: doc.title || '',
    body_html: sanitizedHtml,
    description: sanitizedHtml,   // same sanitized content — no raw HTML leaks
    vendor: doc.vendor || 'Authors Book',
    product_type: doc.type || doc.category || 'Books',
    type: doc.type || doc.category || 'Books',
    updated_at: updatedAt,
    status:
      doc.published !== false && doc.isActive !== false ? 'active' : 'draft',
    handle: doc.handle || '',
    sku,
    price: priceNum,
    compareAtPrice: doc.compareAtPrice,
    inventory: { quantity: inventoryQuantity, policy: inventoryPolicy },
    tags,
    variants: [variant],
    image: { src: firstImageSrc },
    images,
    genre: doc.genre || '',
    category: doc.category || 'Media > Books',
    seoTitle: doc.seoTitle || '',
    seoDescription: doc.seoDescription || '',
    language: doc.language || '',
    color: doc.color || '',
    material: doc.material || '',
    bookmarkShape: doc.bookmarkShape || '',
    targetAudience: doc.targetAudience || '',
  };
}
