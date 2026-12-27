/// <reference types="vitest" />
import {defineConfig} from 'vitest/config';

export default defineConfig({
  define: {
    // Tests always exercise the enabled paths. Build-time gating (off on
    // `main` via build-flags.ts) is purely a release-bundle optimization
    // — verified by bundle inspection, not by vitest. If we honored the
    // branch fallback here, perfLogger / logger.debug tests would
    // silently no-op on the `main` branch and only catch regressions on
    // dev/feature branches.
    __PERF_ENABLED__: JSON.stringify(true),
    __DEBUG_ENABLED__: JSON.stringify(true),
    __TEST_BUILD__: JSON.stringify(true),
    __SCRIPT_URL__: JSON.stringify(
      'https://github.com/AkaringoP/Danbooru-Insights/raw/build/danbooruinsights.user.js',
    ),
  },
  test: {
    environment: 'node',
    globals: true,
    passWithNoTests: true,
    // Exclude Playwright e2e specs — they use @playwright/test which is
    // not vitest-compatible. Run those via `npm run test:e2e`.
    exclude: ['build/**', 'dist/**', 'node_modules/**', 'test/e2e/**'],
    // Only with `npm run coverage` (CI, and by hand before merging). The
    // thresholds are floors that go up with the work and never down: raise
    // them when the run is a point or more above.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text-summary', 'json-summary'],
      thresholds: {lines: 86, statements: 84, functions: 85, branches: 75},
    },
  },
});
