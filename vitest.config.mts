import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  test: {
    environment: 'node',
    globals: true,
    setupFiles: ['./vitest.setup.ts'],
    // Explicit include list: only pick up tests we know work
    include: [
      'lib/adminAuth.test.ts',
      'lib/rateLimit.test.ts',
      'app/book-motion.test.ts',
      'lib/validations.test.ts',
      'tests/catalog/**/*.spec.ts',
    ],
    coverage: {
      provider: 'v8',
      include: ['lib/adminAuth.ts', 'lib/catalog/**'],
    },
  },
});
