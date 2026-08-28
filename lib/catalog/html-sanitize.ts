/**
 * lib/catalog/html-sanitize.ts
 *
 * Robust, pure-TypeScript parser-based HTML sanitizer for Shiprocket catalog
 * product descriptions.
 *
 * Designed specifically for serverless environments (Vercel, AWS Lambda)
 * with ZERO native dependencies (no JSDOM/canvas native crashes).
 *
 * Features:
 *  - Parser-based (AST token stream), NOT a blind global regex
 *  - Strips all orphaned/unbalanced closing tags (e.g. stray </b>, </i>, </span>)
 *  - Automatically auto-closes unclosed tags at the end
 *  - Strips empty formatting tags: <b></b>, <i></i>, <strong></strong>, <em></em>, <u></u>, <a></a>, <p></p>
 *  - Removes browser/AI/search source-attribution nodes and their contents:
 *      <source-footnote>, <sources-carousel-inline>, <source-inline-chips>,
 *      <source-inline-chip>, <script>, <style>, <noscript>, <iframe>, etc.
 *  - Strips all <span> and <div> wrappers (unwraps to clean inline text,
 *      eliminating citation-*, pjBG2e, and fragmented span DOM residue)
 *  - Strips Angular/browser attributes: _nghost-*, _ngcontent-*, ng-version,
 *      data-huuid, data-turn-source-index, data-dtld, etc.
 *  - Strips Google Search classes: QVRyCf, pjBG2e, citation-*
 *  - Strips inline styles: style="..."
 *  - Strips unsupported URL schemes from <a> and <img>: chatgpt://, generic-entity://,
 *      javascript:, data:, etc.
 *  - Strips Google Search tracking links from <a> (converts to safe link or text)
 *  - Preserves legitimate semantic HTML: p, br, strong, em, b, i, u, ul, ol, li,
 *      h2, h3, h4, h5, h6, a (safe hrefs only), img (src/alt only),
 *      blockquote, pre, code
 *  - Decodes unicode escape sequences (e.g. \u003c, \u003e, \u0026) and cleans non-standard spaces
 */

// ── Configuration ────────────────────────────────────────────────────────────

const ALLOWED_TAGS = new Set([
  'p', 'br', 'strong', 'em', 'b', 'i', 'u',
  'ul', 'ol', 'li',
  'h2', 'h3', 'h4', 'h5', 'h6',
  'a', 'img',
  'blockquote', 'pre', 'code',
]);

const FORBID_TAGS_WITH_CONTENT = new Set([
  'source-footnote',
  'sources-carousel-inline',
  'source-inline-chips',
  'source-inline-chip',
  'script',
  'style',
  'noscript',
  'iframe',
  'object',
  'embed',
  'form',
  'input',
  'button',
  'select',
  'textarea',
  'link',
  'meta',
]);

const VOID_TAGS = new Set([
  'br', 'img', 'hr', 'input', 'link', 'meta', 'area', 'base', 'col', 'embed',
  'param', 'source', 'track', 'wbr',
]);

const UNSAFE_SCHEMES = /^(javascript|data|chatgpt|generic-entity|vbscript|blob):/i;
const GOOGLE_TRACKING = /^https?:\/\/(www\.)?google\.[a-z.]+\/url[?#]/i;

// ── HTML Tokenizer & AST ─────────────────────────────────────────────────────

interface HTMLToken {
  type: 'tag_open' | 'tag_close' | 'tag_self_closing' | 'text' | 'comment';
  tagName?: string;
  attributes?: Record<string, string>;
  raw?: string;
  text?: string;
}

/**
 * Tokenize an HTML string into structured tokens.
 */
function tokenizeHTML(html: string): HTMLToken[] {
  const tokens: HTMLToken[] = [];
  let pos = 0;
  const len = html.length;

  while (pos < len) {
    if (html.startsWith('<!--', pos)) {
      const endComment = html.indexOf('-->', pos + 4);
      const endPos = endComment === -1 ? len : endComment + 3;
      tokens.push({ type: 'comment', raw: html.slice(pos, endPos) });
      pos = endPos;
      continue;
    }

    if (html[pos] === '<') {
      const nextChar = html[pos + 1];

      // End tag </tag>
      if (nextChar === '/') {
        const endClose = html.indexOf('>', pos);
        if (endClose !== -1) {
          const tagContent = html.slice(pos + 2, endClose).trim();
          const tagName = tagContent.split(/\s+/)[0].toLowerCase();
          tokens.push({ type: 'tag_close', tagName });
          pos = endClose + 1;
          continue;
        }
      }

      // Start tag or self-closing tag <tag ...>
      if (/[a-zA-Z]/.test(nextChar)) {
        let tagEnd = -1;
        let inQuote: string | null = null;

        for (let i = pos + 1; i < len; i++) {
          const char = html[i];
          if (inQuote) {
            if (char === inQuote) inQuote = null;
          } else if (char === '"' || char === "'") {
            inQuote = char;
          } else if (char === '>') {
            tagEnd = i;
            break;
          }
        }

        if (tagEnd !== -1) {
          const tagStr = html.slice(pos + 1, tagEnd).trim();
          const isSelfClosing = tagStr.endsWith('/') || VOID_TAGS.has(tagStr.split(/\s+/)[0].toLowerCase());
          const cleanTagStr = tagStr.replace(/\/$/, '').trim();

          const tagNameMatch = cleanTagStr.match(/^([a-zA-Z0-9_-]+)/);
          if (tagNameMatch) {
            const tagName = tagNameMatch[1].toLowerCase();
            const attrStr = cleanTagStr.slice(tagName.length).trim();
            const attributes = parseAttributes(attrStr);

            tokens.push({
              type: isSelfClosing ? 'tag_self_closing' : 'tag_open',
              tagName,
              attributes,
            });
            pos = tagEnd + 1;
            continue;
          }
        }
      }
    }

    // Regular text
    const nextTag = html.indexOf('<', pos);
    const endText = nextTag === -1 ? len : nextTag;
    const text = html.slice(pos, endText);
    if (text) {
      tokens.push({ type: 'text', text });
    }
    pos = endText;
  }

  return tokens;
}

/**
 * Parse attribute key-value pairs from attribute string.
 */
function parseAttributes(attrStr: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  if (!attrStr) return attrs;

  const attrRegex = /([a-zA-Z0-9_@:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let match: RegExpExecArray | null;

  while ((match = attrRegex.exec(attrStr)) !== null) {
    const name = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[name] = val;
  }

  return attrs;
}

function isSafeHref(href: string): boolean {
  if (!href) return false;
  const clean = href.trim();
  if (UNSAFE_SCHEMES.test(clean)) return false;
  if (GOOGLE_TRACKING.test(clean)) return false;
  if (/^[/#.]/.test(clean)) return true;
  try {
    const url = new URL(clean);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Pre-process string to decode literal unicode escapes (\u003c, \u003e)
 * and normalize spaces.
 */
function preprocessHtml(raw: string): string {
  return raw
    .replace(/\\u003c/gi, '<')
    .replace(/\\u003e/gi, '>')
    .replace(/\\u0026/gi, '&')
    .replace(/\\u0022/gi, '"')
    .replace(/\\u0027/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/[\u200B\u200C\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ');
}

// ── Sanitizer Pipeline ───────────────────────────────────────────────────────

/**
 * Sanitize a raw HTML string for Shiprocket catalog output.
 */
export function sanitizeCatalogHtml(rawHtml: string | null | undefined): string {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  const preprocessed = preprocessHtml(rawHtml.trim());
  if (!preprocessed) return '';

  try {
    const tokens = tokenizeHTML(preprocessed);
    const output: string[] = [];
    const discardStack: string[] = [];
    const openTagsStack: string[] = [];

    for (const token of tokens) {
      // 1. Comments are dropped
      if (token.type === 'comment') {
        continue;
      }

      // 2. Handle tags that should be completely dropped along with their inner contents
      if (token.type === 'tag_open') {
        const tag = token.tagName || '';
        if (FORBID_TAGS_WITH_CONTENT.has(tag)) {
          discardStack.push(tag);
          continue;
        }
      }

      if (token.type === 'tag_close') {
        const tag = token.tagName || '';
        if (discardStack.length > 0 && discardStack[discardStack.length - 1] === tag) {
          discardStack.pop();
          continue;
        }
      }

      // If we are inside a forbidden element (like <source-footnote>...</source-footnote>), skip everything
      if (discardStack.length > 0) {
        continue;
      }

      // 3. Process Text tokens
      if (token.type === 'text') {
        output.push(token.text || '');
        continue;
      }

      // 4. Process Start and Self-Closing tags
      if (token.type === 'tag_open' || token.type === 'tag_self_closing') {
        const tag = token.tagName || '';

        // If tag is allowed
        if (ALLOWED_TAGS.has(tag)) {
          const safeAttrs: string[] = [];
          const attrs = token.attributes || {};

          if (tag === 'a') {
            const href = attrs.href || '';
            if (isSafeHref(href)) {
              safeAttrs.push(`href="${escapeAttr(href)}"`);
            }
            if (attrs.title) {
              safeAttrs.push(`title="${escapeAttr(attrs.title)}"`);
            }
          } else if (tag === 'img') {
            const src = attrs.src || '';
            if (src && !UNSAFE_SCHEMES.test(src.trim())) {
              safeAttrs.push(`src="${escapeAttr(src)}"`);
            }
            if (attrs.alt) {
              safeAttrs.push(`alt="${escapeAttr(attrs.alt)}"`);
            }
            if (attrs.title) {
              safeAttrs.push(`title="${escapeAttr(attrs.title)}"`);
            }
          }

          const attrStr = safeAttrs.length > 0 ? ` ${safeAttrs.join(' ')}` : '';
          output.push(`<${tag}${attrStr}>`);

          if (!VOID_TAGS.has(tag) && token.type !== 'tag_self_closing') {
            openTagsStack.push(tag);
          }
        }
        // If not in ALLOWED_TAGS (e.g. <span>, <div>, <mark>), tag is stripped and inner text preserved
        continue;
      }

      // 5. Process End tags
      if (token.type === 'tag_close') {
        const tag = token.tagName || '';
        if (ALLOWED_TAGS.has(tag) && !VOID_TAGS.has(tag)) {
          // Check if this tag was actually opened
          const idx = openTagsStack.lastIndexOf(tag);
          if (idx !== -1) {
            // Close all tags opened after this one (auto-close nesting)
            while (openTagsStack.length > idx) {
              const closedTag = openTagsStack.pop();
              output.push(`</${closedTag}>`);
            }
          }
          // If not found in stack, it's an ORPHANED closing tag (like a stray </b>) -> DROP IT!
        }
        continue;
      }
    }

    // Auto-close any unclosed tags remaining at the end
    while (openTagsStack.length > 0) {
      const remainingTag = openTagsStack.pop();
      output.push(`</${remainingTag}>`);
    }

    const rawSanitized = output.join('');
    return collapseBlankParagraphs(rawSanitized);
  } catch {
    return '';
  }
}

function escapeAttr(str: string): string {
  return str.replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Remove empty tags, collapse whitespace and excess line breaks */
function collapseBlankParagraphs(html: string): string {
  let cleaned = html;

  // Repeatedly remove empty inline/block tags until stable
  const emptyTagRegex = /<(b|i|strong|em|u|span|p|a|h[1-6]|li|ul|ol)[^>]*>\s*<\/\1>/gi;
  let prev = '';
  while (prev !== cleaned) {
    prev = cleaned;
    cleaned = cleaned.replace(emptyTagRegex, '');
  }

  return cleaned
    .replace(/(<br\s*\/?>\s*){3,}/gi, '<br><br>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s+<\/p>/gi, '</p>')
    .replace(/<p>\s+/gi, '<p>')
    .trim();
}

// ── Contamination detector ───────────────────────────────────────────────────

export interface ContaminationReport {
  isContaminated: boolean;
  patterns: string[];
}

/**
 * Fast text-level scan for known browser/search/AI DOM contamination.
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
