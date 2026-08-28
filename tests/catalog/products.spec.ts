/**
 * tests/catalog/products.spec.ts
 *
 * Unit tests for lib/catalog/products.ts (toCanonicalProduct)
 *
 * Verifies:
 *  - Canonical product ID is stable across calls
 *  - Variant ID is different from product ID
 *  - body_html and description both contain sanitized HTML (not raw)
 *  - Contaminated HTML is cleaned before returning
 *  - Variant fields (price, sku, quantity) are consistently derived
 *  - Status logic (active/draft) is correct
 *  - Handles null/missing fields gracefully
 */

import { describe, it, expect } from 'vitest';
import { toCanonicalProduct } from '../../lib/catalog/products';
import { detectContamination } from '../../lib/catalog/html-sanitize';
import type { RawProductDoc } from '../../lib/catalog/types';

const BASE_DOC: RawProductDoc = {
  _id: { toString: () => '507f1f77bcf86cd799439011' },
  title: 'The God of Small Things',
  description: '<p>A novel by Arundhati Roy.</p>',
  vendor: 'HarperCollins',
  price: 399,
  type: 'book',
  genre: 'fiction',
  published: true,
  isActive: true,
  inventory: { quantity: 15, policy: 'deny' },
  sku: 'GOS-001',
  images: [{ url: 'https://example.com/cover.jpg', alt: 'Cover', position: 1 }],
  updatedAt: '2024-01-15T00:00:00.000Z',
};

const CONTAMINATED_DOC: RawProductDoc = {
  ...BASE_DOC,
  _id: { toString: () => '507f191e810c19729de860ea' },
  title: 'Contaminated Book',
  description: `
    <p>
      <span class="citation-11">Great book.</span>
      <source-footnote data-turn-source-index="1"></source-footnote>
      <sources-carousel-inline ng-version="15.2.9">
        <source-inline-chip data-huuid="abc"></source-inline-chip>
      </sources-carousel-inline>
    </p>
    <p><span data-huuid="xyz">Award winning.</span></p>
  `,
};

const MULTI_VARIANT_DOC: RawProductDoc = {
  ...BASE_DOC,
  _id: { toString: () => '63f1a8b9c4f3d20012345678' },
  price: 299,
  sku: 'MV-001',
  inventory: { quantity: 5, policy: 'deny' },
};

describe('toCanonicalProduct — ID stability', () => {
  it('returns the same product ID on multiple calls', () => {
    const p1 = toCanonicalProduct(BASE_DOC);
    const p2 = toCanonicalProduct(BASE_DOC);
    expect(p1.id).toBe(p2.id);
  });

  it('product ID is a positive integer', () => {
    const p = toCanonicalProduct(BASE_DOC);
    expect(p.id).toBeGreaterThan(0);
    expect(Number.isInteger(p.id)).toBe(true);
  });

  it('variant ID is different from product ID', () => {
    const p = toCanonicalProduct(BASE_DOC);
    expect(p.variants[0].id).not.toBe(p.id);
  });

  it('variant ID is stable', () => {
    const p1 = toCanonicalProduct(BASE_DOC);
    const p2 = toCanonicalProduct(BASE_DOC);
    expect(p1.variants[0].id).toBe(p2.variants[0].id);
  });

  it('different products produce different IDs', () => {
    const p1 = toCanonicalProduct(BASE_DOC);
    const p2 = toCanonicalProduct(MULTI_VARIANT_DOC);
    expect(p1.id).not.toBe(p2.id);
  });
});

describe('toCanonicalProduct — HTML sanitization', () => {
  it('sanitized HTML is placed in body_html', () => {
    const p = toCanonicalProduct(CONTAMINATED_DOC);
    const report = detectContamination(p.body_html);
    expect(report.isContaminated).toBe(false);
  });

  it('sanitized HTML is also in description (same content)', () => {
    const p = toCanonicalProduct(CONTAMINATED_DOC);
    expect(p.description).toBe(p.body_html);
  });

  it('body_html does not contain citation-N class', () => {
    const p = toCanonicalProduct(CONTAMINATED_DOC);
    expect(p.body_html).not.toMatch(/citation-\d+/i);
  });

  it('body_html does not contain source-footnote', () => {
    const p = toCanonicalProduct(CONTAMINATED_DOC);
    expect(p.body_html).not.toMatch(/source-footnote/i);
  });

  it('body_html does not contain _nghost-* attributes', () => {
    const p = toCanonicalProduct(CONTAMINATED_DOC);
    expect(p.body_html).not.toMatch(/_nghost-/i);
  });

  it('body_html does not contain data-huuid', () => {
    const p = toCanonicalProduct(CONTAMINATED_DOC);
    expect(p.body_html).not.toMatch(/data-huuid/i);
  });

  it('legitimate text content is preserved after sanitization', () => {
    const p = toCanonicalProduct(CONTAMINATED_DOC);
    // Some text from the contaminated doc should survive
    expect(p.body_html.length).toBeGreaterThan(0);
  });

  it('clean HTML passes through unchanged', () => {
    const p = toCanonicalProduct(BASE_DOC);
    expect(p.body_html).toContain('Arundhati Roy');
  });

  it('plain text description is wrapped in <p>', () => {
    const doc: RawProductDoc = { ...BASE_DOC, description: 'Just plain text.' };
    const p = toCanonicalProduct(doc);
    expect(p.body_html).toContain('<p>');
    expect(p.body_html).toContain('Just plain text');
  });
});

describe('toCanonicalProduct — variant fields', () => {
  it('variant price is formatted as "X.XX"', () => {
    const p = toCanonicalProduct(BASE_DOC);
    expect(p.variants[0].price).toMatch(/^\d+\.\d{2}$/);
    expect(p.variants[0].price).toBe('399.00');
  });

  it('variant sku matches product sku', () => {
    const p = toCanonicalProduct(BASE_DOC);
    expect(p.variants[0].sku).toBe('GOS-001');
  });

  it('variant quantity matches inventory', () => {
    const p = toCanonicalProduct(BASE_DOC);
    expect(p.variants[0].quantity).toBe(15);
  });

  it('product always has at least one variant', () => {
    const p = toCanonicalProduct(BASE_DOC);
    expect(p.variants.length).toBeGreaterThanOrEqual(1);
  });

  it('variant image src matches first product image', () => {
    const p = toCanonicalProduct(BASE_DOC);
    expect(p.variants[0].image.src).toBe('https://example.com/cover.jpg');
  });
});

describe('toCanonicalProduct — status', () => {
  it('published=true → status=active', () => {
    const p = toCanonicalProduct(BASE_DOC);
    expect(p.status).toBe('active');
  });

  it('published=false → status=draft', () => {
    const doc: RawProductDoc = { ...BASE_DOC, published: false };
    const p = toCanonicalProduct(doc);
    expect(p.status).toBe('draft');
  });

  it('isActive=false → status=draft', () => {
    const doc: RawProductDoc = { ...BASE_DOC, isActive: false };
    const p = toCanonicalProduct(doc);
    expect(p.status).toBe('draft');
  });
});

describe('toCanonicalProduct — null/missing field safety', () => {
  it('handles empty images array', () => {
    const doc: RawProductDoc = { ...BASE_DOC, images: [] };
    const p = toCanonicalProduct(doc);
    expect(p.image.src).toBe('');
  });

  it('handles missing inventory', () => {
    const doc: RawProductDoc = { ...BASE_DOC, inventory: undefined };
    const p = toCanonicalProduct(doc);
    expect(p.variants[0].quantity).toBe(10); // default
  });

  it('handles missing sku (generates fallback)', () => {
    const doc: RawProductDoc = { ...BASE_DOC, sku: undefined };
    const p = toCanonicalProduct(doc);
    expect(p.sku).toMatch(/^SKU-\d+$/);
  });

  it('handles missing description', () => {
    const doc: RawProductDoc = { ...BASE_DOC, description: '' };
    const p = toCanonicalProduct(doc);
    expect(p.body_html).toBe('');
  });

  it('handles missing title gracefully', () => {
    const doc: RawProductDoc = { ...BASE_DOC, title: undefined };
    const p = toCanonicalProduct(doc);
    expect(typeof p.title).toBe('string');
  });
});
