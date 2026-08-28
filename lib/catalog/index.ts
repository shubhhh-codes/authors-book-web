/**
 * lib/catalog/index.ts
 *
 * Barrel export for the canonical catalog layer.
 * All catalog API routes should import from here.
 */

export * from './types';
export * from './ids';
export * from './normalize';
export * from './html-sanitize';
export * from './validators';
export * from './pagination';
export * from './products';
export * from './collections';
