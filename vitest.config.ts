import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // describe/it/expect/vi as globals, as the suites were written for Jest.
    globals: true,
    environment: 'node',
    include: ['__tests__/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.d.ts', 'src/index.ts'],
      reporter: ['text', 'lcov', 'html'],
      reportsDirectory: 'coverage',
      thresholds: { branches: 80, functions: 80, lines: 80, statements: 80 },
    },
  },
});
