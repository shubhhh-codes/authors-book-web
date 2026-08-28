/**
 * tests/catalog/handles.spec.ts
 *
 * Tests for URL-safe handle generation and encode/decode round-trips.
 *
 * Verifies:
 *  - toSlug produces URL-safe handles for all dangerous input characters
 *  - encodeHandle/decodeHandle round-trip is lossless for canonical slugs
 *  - splitGenre correctly atomises semicolon-delimited genre strings
 *  - canonicalGenreSlugs filters non-canonical terms
 *  - isUrlSafeHandle correctly classifies handles
 */

import { describe, it, expect } from 'vitest';
import {
  toSlug,
  splitGenre,
  canonicalGenreSlugs,
  isUrlSafeHandle,
  encodeHandle,
  decodeHandle,
  slugToTitle,
} from '../../lib/catalog/normalize';

describe('toSlug', () => {
  const cases: [string, string][] = [
    ['fiction',                 'fiction'],
    ['Self Help',               'self-help'],
    ['Sci-Fi & Fantasy',        'sci-fi-fantasy'],
    ['book; literature',        'book-literature'],
    ['book; drama; literature', 'book-drama-literature'],
    ['literature; book; biography', 'literature-book-biography'],
    ["children's books",        'childrens-books'],
    ["\u2019s classic",         's-classic'],    // unicode right single quotation mark
    ['  spaces  ',              'spaces'],
    ['%percent%',               'percent'],
    ['+plus+',                  'plus'],
    ['?query=1',                'query-1'],
    ['#hash',                   'hash'],
    ['path/segment',            'path-segment'],
    ['double--hyphen',          'double-hyphen'],
    ['-leading-trailing-',      'leading-trailing'],
  ];

  for (const [input, expected] of cases) {
    it(`"${input}" → "${expected}"`, () => {
      expect(toSlug(input)).toBe(expected);
    });
  }

  it('produces URL-safe handles for all special characters', () => {
    const specials = '& ; \' \u2019 % + / ? # @ ! ( ) [ ] { } = , . < > ^ * ~';
    const result = toSlug(specials);
    expect(isUrlSafeHandle(result) || result === '').toBe(true);
  });
});

describe('splitGenre', () => {
  it('splits semicolon-delimited genre into atomic slugs', () => {
    expect(splitGenre('book; drama; literature')).toEqual(['book', 'drama', 'literature']);
  });

  it('handles single term', () => {
    expect(splitGenre('fiction')).toEqual(['fiction']);
  });

  it('handles comma-delimited', () => {
    expect(splitGenre('book, novel')).toEqual(['book', 'novel']);
  });

  it('handles pipe-delimited', () => {
    expect(splitGenre('poetry|drama')).toEqual(['poetry', 'drama']);
  });

  it('normalises each part via toSlug', () => {
    expect(splitGenre('Self Help; Sci-Fi')).toEqual(['self-help', 'sci-fi']);
  });

  it('removes empty parts', () => {
    expect(splitGenre('book;;literature')).toEqual(['book', 'literature']);
  });

  it('handles empty string', () => {
    expect(splitGenre('')).toEqual([]);
  });

  it('handles null/undefined gracefully', () => {
    // @ts-expect-error testing runtime safety
    expect(splitGenre(null)).toEqual([]);
    // @ts-expect-error testing runtime safety
    expect(splitGenre(undefined)).toEqual([]);
  });
});

describe('canonicalGenreSlugs', () => {
  it('returns canonical terms from a composite genre', () => {
    const result = canonicalGenreSlugs('book; drama; literature');
    expect(result).toContain('book');
    expect(result).toContain('drama');
    expect(result).toContain('literature');
  });

  it('filters out non-canonical terms', () => {
    const result = canonicalGenreSlugs('book; asasd; test123; mystery');
    expect(result).toContain('book');
    expect(result).toContain('mystery');
    expect(result).not.toContain('asasd');
    expect(result).not.toContain('test123');
  });

  it('returns empty for purely non-canonical genre', () => {
    expect(canonicalGenreSlugs('asdf')).toEqual([]);
    expect(canonicalGenreSlugs('qwerty; xyz123')).toEqual([]);
  });

  it('returns [] for empty input', () => {
    expect(canonicalGenreSlugs('')).toEqual([]);
  });
});

describe('isUrlSafeHandle', () => {
  it('accepts simple lowercase slug', () => {
    expect(isUrlSafeHandle('fiction')).toBe(true);
    expect(isUrlSafeHandle('self-help')).toBe(true);
    expect(isUrlSafeHandle('sci-fi')).toBe(true);
    expect(isUrlSafeHandle('a')).toBe(true);
  });

  it('rejects handles with punctuation', () => {
    expect(isUrlSafeHandle('book; drama')).toBe(false);
    expect(isUrlSafeHandle('self help')).toBe(false);
    expect(isUrlSafeHandle("children's")).toBe(false);
    expect(isUrlSafeHandle('fiction!')).toBe(false);
    expect(isUrlSafeHandle('{handle}')).toBe(false);
  });

  it('rejects handles starting/ending with hyphen', () => {
    expect(isUrlSafeHandle('-fiction')).toBe(false);
    expect(isUrlSafeHandle('fiction-')).toBe(false);
  });
});

describe('encodeHandle / decodeHandle round-trip', () => {
  const slugs = [
    'fiction',
    'self-help',
    'sci-fi',
    'non-fiction',
    'young-adult',
    'biography',
    'literary-fiction',
  ];

  for (const slug of slugs) {
    it(`"${slug}" round-trips through encode → decode`, () => {
      const encoded = encodeHandle(slug);
      const decoded = decodeHandle(encoded);
      expect(decoded).toBe(slug);
    });
  }

  it('encodeHandle produces URL-safe output', () => {
    // Already URL-safe slugs should come through unchanged
    expect(encodeHandle('fiction')).toBe('fiction');
    expect(encodeHandle('self-help')).toBe('self-help');
  });

  it('decodeHandle handles malformed encoded string gracefully', () => {
    // Should not throw
    expect(() => decodeHandle('%GG')).not.toThrow();
  });
});

describe('slugToTitle', () => {
  const cases: [string, string][] = [
    ['fiction',   'Fiction'],
    ['self-help', 'Self Help'],
    ['sci-fi',    'Sci Fi'],
    ['non-fiction', 'Non Fiction'],
    ['young-adult', 'Young Adult'],
  ];

  for (const [slug, title] of cases) {
    it(`"${slug}" → "${title}"`, () => {
      expect(slugToTitle(slug)).toBe(title);
    });
  }
});
