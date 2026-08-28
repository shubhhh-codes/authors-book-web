/**
 * tests/catalog/html-sanitize.spec.ts
 *
 * Unit tests for lib/catalog/html-sanitize.ts
 *
 * Tests use REAL contaminated HTML patterns extracted from the live API
 * (cited in the remediation report) plus edge cases.
 *
 * Verifies:
 *  - All known contamination patterns are removed
 *  - Legitimate semantic content is preserved
 *  - Safe links are preserved; unsafe links are stripped/demoted
 *  - Inline styles, data-*, _nghost-*, class attributes are removed
 *  - Script/noscript/iframe are removed
 *  - All <span> wrappers are unwrapped to clean text
 *  - Orphaned closing tags (stray </b>, </i>, </span>) are removed
 *  - Unclosed tags are automatically closed
 *  - Empty formatting tags (<b></b>, <p></p>) are removed
 *  - Unicode-escaped HTML tags (\u003c, \u003e) are processed and cleaned
 *  - Empty/null input returns empty string without throwing
 */

import { describe, it, expect } from 'vitest';
import { sanitizeCatalogHtml, detectContamination } from '../../lib/catalog/html-sanitize';

// ── Real contaminated HTML from the live API ──────────────────────────────────

const CONTAMINATED_CITATION = `
<p>
  <span class="citation-11">
    The God of Small Things is a novel by Arundhati Roy.
    <source-footnote data-turn-source-index="11"></source-footnote>
  </span>
  <sources-carousel-inline ng-version="15.2.9" _nghost-serverapp-c213="">
    <source-inline-chips _ngcontent-serverapp-c213="">
      <source-inline-chip data-dtld="google.com"></source-inline-chip>
    </source-inline-chips>
  </sources-carousel-inline>
</p>
`;

const CONTAMINATED_ANGULAR = `
<div ng-version="13.0.0" _nghost-ng-c42="" _ngcontent-ng-c42="">
  <p _ngcontent-ng-c42="">A beautiful novel set in Kerala.</p>
</div>
`;

const CONTAMINATED_DATA_HUUID = `
<p><span data-huuid="abc-123">Book description here.</span></p>
`;

const CONTAMINATED_GOOGLE_CLASS = `
<p>
  <mark class="QVRyCf">award-winning</mark>
  <span class="pjBG2e">Booker Prize</span> winner.
</p>
`;

const CONTAMINATED_CHATGPT_LINK = `
<p>See <a href="chatgpt://open?query=book">AI description</a> for more.</p>
`;

const CONTAMINATED_GOOGLE_TRACKING = `
<p>
  Read more at
  <a href="https://www.google.com/url?q=https://example.com&sa=D&source=docs">this link</a>.
</p>
`;

const CONTAMINATED_UNSAFE_SCHEME = `
<p>Click <a href="javascript:alert(1)">here</a> or 
   <a href="generic-entity://book/123">this entity</a>.</p>
`;

const CONTAMINATED_INLINE_STYLE = `
<p style="color: red; font-size: 14px;">Styled text here.</p>
`;

const CONTAMINATED_SCRIPT = `
<p>Description.</p>
<script>alert('xss')</script>
<noscript>No JS</noscript>
`;

// Legitimate HTML that must survive sanitization
const CLEAN_HTML = `
<h2>About this book</h2>
<p>A <strong>landmark</strong> novel about <em>love</em> and loss.</p>
<ul>
  <li>Award-winning author</li>
  <li>International bestseller</li>
</ul>
<p>Available in <a href="https://example.com/buy">hardcover</a>.</p>
`;

// ── detectContamination tests ─────────────────────────────────────────────────

describe('detectContamination', () => {
  it('detects citation-N class', () => {
    const result = detectContamination(CONTAMINATED_CITATION);
    expect(result.isContaminated).toBe(true);
    expect(result.patterns.some((p) => p.includes('citation'))).toBe(true);
  });

  it('detects source-footnote element', () => {
    const result = detectContamination(CONTAMINATED_CITATION);
    expect(result.patterns.some((p) => p.includes('source-footnote'))).toBe(true);
  });

  it('detects sources-carousel-inline element', () => {
    const result = detectContamination(CONTAMINATED_CITATION);
    expect(result.patterns.some((p) => p.includes('carousel'))).toBe(true);
  });

  it('detects source-inline-chip', () => {
    const result = detectContamination(CONTAMINATED_CITATION);
    expect(result.patterns.some((p) => p.includes('inline-chip'))).toBe(true);
  });

  it('detects _nghost-* attribute', () => {
    const result = detectContamination(CONTANGULAR_HELPER(CONTAMINATED_ANGULAR));
    expect(result.isContaminated).toBe(true);
    expect(result.patterns.some((p) => p.includes('_nghost'))).toBe(true);
  });

  it('detects _ngcontent-* attribute', () => {
    const result = detectContamination(CONTAMINATED_ANGULAR);
    expect(result.patterns.some((p) => p.includes('_ngcontent'))).toBe(true);
  });

  it('detects ng-version attribute', () => {
    const result = detectContamination(CONTAMINATED_ANGULAR);
    expect(result.patterns.some((p) => p.includes('ng-version'))).toBe(true);
  });

  it('detects data-huuid attribute', () => {
    const result = detectContamination(CONTAMINATED_DATA_HUUID);
    expect(result.isContaminated).toBe(true);
    expect(result.patterns.some((p) => p.includes('data-huuid'))).toBe(true);
  });

  it('detects Google Search class QVRyCf', () => {
    const result = detectContamination(CONTAMINATED_GOOGLE_CLASS);
    expect(result.isContaminated).toBe(true);
  });

  it('detects chatgpt:// URL scheme', () => {
    const result = detectContamination(CONTAMINATED_CHATGPT_LINK);
    expect(result.isContaminated).toBe(true);
    expect(result.patterns.some((p) => p.includes('chatgpt'))).toBe(true);
  });

  it('detects Google tracking URLs', () => {
    const result = detectContamination(CONTAMINATED_GOOGLE_TRACKING);
    expect(result.isContaminated).toBe(true);
    expect(result.patterns.some((p) => p.includes('Google tracking'))).toBe(true);
  });

  it('does not flag clean HTML as contaminated', () => {
    const result = detectContamination(CLEAN_HTML);
    expect(result.isContaminated).toBe(false);
    expect(result.patterns).toHaveLength(0);
  });

  it('handles null/undefined gracefully', () => {
    expect(detectContamination(null).isContaminated).toBe(false);
    expect(detectContamination(undefined).isContaminated).toBe(false);
    expect(detectContamination('').isContaminated).toBe(false);
  });
});

function CONTANGULAR_HELPER(html: string) {
  return html;
}

// ── sanitizeCatalogHtml tests ──────────────────────────────────────────────────

describe('sanitizeCatalogHtml', () => {
  it('returns empty string for null/undefined/empty', () => {
    expect(sanitizeCatalogHtml(null)).toBe('');
    expect(sanitizeCatalogHtml(undefined)).toBe('');
    expect(sanitizeCatalogHtml('')).toBe('');
    expect(sanitizeCatalogHtml('   ')).toBe('');
  });

  it('removes citation-N class and unwrap spans to visible text', () => {
    const result = sanitizeCatalogHtml(CONTAMINATED_CITATION);
    expect(result).not.toMatch(/citation-\d+/i);
    expect(result).not.toMatch(/<span/i);
    expect(result).toContain('Arundhati Roy');
  });

  it('removes source-footnote elements entirely (including content)', () => {
    const result = sanitizeCatalogHtml(CONTAMINATED_CITATION);
    expect(result).not.toMatch(/source-footnote/i);
  });

  it('removes sources-carousel-inline', () => {
    const result = sanitizeCatalogHtml(CONTAMINATED_CITATION);
    expect(result).not.toMatch(/sources-carousel-inline/i);
  });

  it('removes source-inline-chip', () => {
    const result = sanitizeCatalogHtml(CONTAMINATED_CITATION);
    expect(result).not.toMatch(/source-inline-chip/i);
  });

  it('removes _nghost-* attributes', () => {
    const result = sanitizeCatalogHtml(CONTAMINATED_ANGULAR);
    expect(result).not.toMatch(/_nghost-/i);
    expect(result).toContain('Kerala');
  });

  it('removes _ngcontent-* attributes', () => {
    const result = sanitizeCatalogHtml(CONTAMINATED_ANGULAR);
    expect(result).not.toMatch(/_ngcontent-/i);
  });

  it('removes ng-version attribute', () => {
    const result = sanitizeCatalogHtml(CONTAMINATED_ANGULAR);
    expect(result).not.toMatch(/ng-version/i);
  });

  it('removes data-huuid attribute', () => {
    const result = sanitizeCatalogHtml(CONTAMINATED_DATA_HUUID);
    expect(result).not.toMatch(/data-huuid/i);
    expect(result).toContain('Book description here');
  });

  it('removes data-turn-source-index attribute', () => {
    const result = sanitizeCatalogHtml(CONTAMINATED_CITATION);
    expect(result).not.toMatch(/data-turn-source-index/i);
  });

  it('removes class attributes (Google Search classes)', () => {
    const result = sanitizeCatalogHtml(CONTAMINATED_GOOGLE_CLASS);
    expect(result).not.toMatch(/class=/i);
    expect(result).toContain('award-winning');
    expect(result).toContain('Booker Prize');
  });

  it('strips chatgpt:// href (removes unsafe scheme)', () => {
    const result = sanitizeCatalogHtml(CONTAMINATED_CHATGPT_LINK);
    expect(result).not.toMatch(/chatgpt:/i);
    expect(result).toContain('AI description');
  });

  it('strips Google tracking URLs', () => {
    const result = sanitizeCatalogHtml(CONTAMINATED_GOOGLE_TRACKING);
    expect(result).not.toMatch(/google\.com\/url/i);
  });

  it('strips javascript: URLs', () => {
    const result = sanitizeCatalogHtml(CONTAMINATED_UNSAFE_SCHEME);
    expect(result).not.toMatch(/javascript:/i);
  });

  it('strips generic-entity:// URLs', () => {
    const result = sanitizeCatalogHtml(CONTAMINATED_UNSAFE_SCHEME);
    expect(result).not.toMatch(/generic-entity:/i);
  });

  it('removes inline style attributes', () => {
    const result = sanitizeCatalogHtml(CONTAMINATED_INLINE_STYLE);
    expect(result).not.toMatch(/style=/i);
    expect(result).toContain('Styled text here');
  });

  it('removes <script> tags entirely', () => {
    const result = sanitizeCatalogHtml(CONTAMINATED_SCRIPT);
    expect(result).not.toMatch(/<script/i);
    expect(result).not.toMatch(/alert/i);
    expect(result).toContain('Description');
  });

  it('preserves legitimate semantic HTML', () => {
    const result = sanitizeCatalogHtml(CLEAN_HTML);
    expect(result).toContain('About this book');
    expect(result).toContain('landmark');
    expect(result).toContain('love');
    expect(result).toContain('Award-winning author');
    expect(result).toContain('International bestseller');
  });

  it('preserves safe http/https links', () => {
    const result = sanitizeCatalogHtml(CLEAN_HTML);
    expect(result).toMatch(/href="https:\/\/example\.com\/buy"/);
  });

  it('removes orphaned closing tags like stray </b> or </i>', () => {
    const orphaned = '<p>A novel <span class="citation-11">The God of Small Things</span></b> and more.</p>';
    const result = sanitizeCatalogHtml(orphaned);
    expect(result).not.toContain('</b>');
    expect(result).toContain('The God of Small Things and more.');
  });

  it('auto-closes unclosed tags at document end', () => {
    const unclosed = '<p><b>A landmark novel';
    const result = sanitizeCatalogHtml(unclosed);
    expect(result).toBe('<p><b>A landmark novel</b></p>');
  });

  it('removes empty formatting tags like <b></b>, <i> </i>, <p></p>', () => {
    const emptyTags = '<p><b></b><i> </i>Text <strong></strong></p><p></p>';
    const result = sanitizeCatalogHtml(emptyTags);
    expect(result).toBe('<p>Text</p>');
  });

  it('processes and decodes literal unicode escapes', () => {
    const escaped = '\\u003cp\\u003e\\u003cspan class="citation-11"\\u003eTitle\\u003c/span\\u003e\\u003c/b\\u003e\\u003c/p\\u003e';
    const result = sanitizeCatalogHtml(escaped);
    expect(result).toBe('<p>Title</p>');
  });

  it('does not crash on heavily nested or malformed HTML', () => {
    const malformed = '<p><b><i>unclosed tags <div> <span>';
    expect(() => sanitizeCatalogHtml(malformed)).not.toThrow();
  });

  it('does not crash on very long strings', () => {
    const long = '<p>' + 'x'.repeat(100_000) + '</p>';
    expect(() => sanitizeCatalogHtml(long)).not.toThrow();
  });

  it('result does not contain any of the known contamination patterns', () => {
    const all = [
      CONTAMINATED_CITATION,
      CONTAMINATED_ANGULAR,
      CONTAMINATED_DATA_HUUID,
      CONTAMINATED_GOOGLE_CLASS,
      CONTAMINATED_CHATGPT_LINK,
      CONTAMINATED_GOOGLE_TRACKING,
      CONTAMINATED_UNSAFE_SCHEME,
      CONTAMINATED_INLINE_STYLE,
      CONTAMINATED_SCRIPT,
    ].join('\n');

    const result = sanitizeCatalogHtml(all);
    const report = detectContamination(result);

    expect(report.isContaminated).toBe(false);
    expect(report.patterns).toHaveLength(0);
  });
});
