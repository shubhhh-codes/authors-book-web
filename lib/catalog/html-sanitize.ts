/**
 * lib/catalog/html-sanitize.ts
 *
 * Parser-based HTML sanitizer for Shiprocket catalog product descriptions.
 *
 * Uses isomorphic-dompurify (already in package.json) to parse and sanitize
 * HTML without regex — per the remediation report requirement.
 *
 * Removes:
 *  - Browser/AI/search source-attribution elements:
 *      source-footnote, sources-carousel-inline, source-inline-chips,
 *      source-inline-chip
 *  - Angular-generated attributes: _nghost-*, _ngcontent-*, ng-version
 *  - Google Search presentation classes: QVRyCf, pjBG2e, etc.
 *  - Unsafe URL schemes: javascript:, data:, chatgpt:, generic-entity:, vbscript:
 *  - All data-* attributes, all class attributes, all style attributes
 *  - script, style, noscript, iframe, object, embed, form, input, button
 *
 * Preserves:
 *  p, br, strong, em, b, i, ul, ol, li, h2, h3, h4, h5, h6,
 *  a (safe hrefs only), img (src/alt only), blockquote, pre, code, span
 */

import DOMPurify from 'isomorphic-dompurify';

// ── Allowed element tags ─────────────────────────────────────────────────────
const ALLOWED_TAGS = [
  'p', 'br', 'strong', 'em', 'b', 'i',
  'ul', 'ol', 'li',
  'h2', 'h3', 'h4', 'h5', 'h6',
  'a', 'img',
  'blockquote', 'pre', 'code', 'span',
];

// ── Tags to forbid entirely (element + content stripped) ─────────────────────
const FORBID_TAGS = [
  'source-footnote',
  'sources-carousel-inline',
  'source-inline-chips',
  'source-inline-chip',
  'script', 'style', 'noscript', 'iframe', 'object', 'embed',
  'form', 'input', 'button', 'select', 'textarea', 'link', 'meta',
];

// ── Attributes to forbid on every element ────────────────────────────────────
const FORBID_ATTR = [
  'style', 'class',
  'ng-version',
  'data-huuid',
  'data-turn-source-index',
  'data-dtld',
];

// ── Unsafe URL scheme pattern ────────────────────────────────────────────────
const UNSAFE_SCHEME = /^(javascript|data|chatgpt|generic-entity|vbscript|blob):/i;

// ── Google Search tracking URL pattern ───────────────────────────────────────
const GOOGLE_TRACKING = /^https?:\/\/(www\.)?google\.[a-z.]+\/url[?#]/i;

/**
 * Sanitize a raw HTML string for Shiprocket catalog output.
 *
 * Uses DOMPurify for safe, parser-based processing. After DOMPurify's pass,
 * a lightweight post-process strips any remaining unsafe hrefs and data-/ng-
 * attributes that slipped through (belt-and-suspenders).
 *
 * Returns empty string for null/undefined/empty input.
 * Never throws — returns empty string on any error.
 */
export function sanitizeCatalogHtml(rawHtml: string | null | undefined): string {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  const trimmed = rawHtml.trim();
  if (!trimmed) return '';

  try {
    // DOMPurify hook: called after attribute sanitization for each node.
    // We register once, sanitize, then remove.
    DOMPurify.addHook('afterSanitizeAttributes', afterAttributesHook);

    const sanitized = DOMPurify.sanitize(trimmed, {
      ALLOWED_TAGS,
      ALLOWED_ATTR: ['href', 'src', 'alt', 'title'],
      FORBID_TAGS,
      FORBID_ATTR,
      FORCE_BODY: false,
    });

    DOMPurify.removeHook('afterSanitizeAttributes');

    return collapseBlankParagraphs(sanitized);
  } catch {
    // Safety net: never propagate sanitization errors
    try { DOMPurify.removeHook('afterSanitizeAttributes'); } catch { /* ignore */ }
    return '';
  }
}

/**
 * DOMPurify afterSanitizeAttributes hook.
 * Runs on each element after DOMPurify's attribute allowlist is applied.
 */
function afterAttributesHook(node: Element): void {
  // Strip unsafe href schemes and Google tracking URLs
  if (node.tagName === 'A') {
    const href = node.getAttribute('href') || '';
    if (!isSafeHref(href)) {
      node.removeAttribute('href');
    }
  }

  // Strip data-* and _ng* and ng-* attributes that DOMPurify may have missed
  const toRemove: string[] = [];
  for (const attr of Array.from(node.attributes)) {
    if (
      attr.name.startsWith('data-') ||
      attr.name.startsWith('_ng') ||
      attr.name.startsWith('ng-')
    ) {
      toRemove.push(attr.name);
    }
  }
  for (const attr of toRemove) {
    node.removeAttribute(attr);
  }
}

function isSafeHref(href: string): boolean {
  if (!href) return false;
  if (UNSAFE_SCHEME.test(href.trim())) return false;
  if (GOOGLE_TRACKING.test(href)) return false;
  // Relative paths are fine
  if (/^[/#.]/.test(href)) return true;
  // Only http/https
  try {
    const url = new URL(href);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Remove empty <p></p> tags and collapse triple+ line breaks */
function collapseBlankParagraphs(html: string): string {
  return html
    .replace(/<p>\s*<\/p>/gi, '')
    .replace(/(<br\s*\/?>\s*){3,}/gi, '<br><br>')
    .trim();
}

// ── Contamination detector ───────────────────────────────────────────────────

export interface ContaminationReport {
  isContaminated: boolean;
  patterns: string[];
}

/**
 * Fast text-level scan for known browser/search/AI DOM contamination.
 * Used in tests and migration scripts.
 * For actual cleaning, always use sanitizeCatalogHtml().
 */
export function detectContamination(html: string | null | undefined): ContaminationReport {
  if (!html) return { isContaminated: false, patterns: [] };

  const patterns: string[] = [];

  const checks: [RegExp, string][] = [
    [/citation-\d+/i,              'citation-N class'],
    [/source-footnote/i,           'source-footnote element'],
    [/sources-carousel-inline/i,   'sources-carousel-inline element'],
    [/source-inline-chip/i,        'source-inline-chip element'],
    [/_nghost-/i,                  '_nghost-* Angular attribute'],
    [/_ngcontent-/i,               '_ngcontent-* Angular attribute'],
    [/ng-version/i,                'ng-version Angular attribute'],
    [/data-huuid/i,                'data-huuid browser attribute'],
    [/data-turn-source-index/i,    'data-turn-source-index attribute'],
    [/chatgpt:\/\//i,              'chatgpt:// URL scheme'],
    [/generic-entity:\/\//i,       'generic-entity:// URL scheme'],
    [/google\.[a-z.]+\/url\?/i,    'Google tracking URL'],
    [/class="QVRyCf"/i,            'Google Search class QVRyCf'],
    [/class="pjBG2e"/i,            'Google Search class pjBG2e'],
    [/Apple-converted-space/i,     'Apple-converted-space span'],
    [/<script[\s>]/i,              '<script> tag'],
    [/javascript:/i,               'javascript: URL'],
  ];

  for (const [pattern, label] of checks) {
    if (pattern.test(html)) {
      patterns.push(label);
    }
  }

  return { isContaminated: patterns.length > 0, patterns };
}
