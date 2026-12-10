/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { appVersion } from './scripts/version.mjs';

/** The build's date and time in Israel (dd.mm.yyyy, HH:MM), for the build stamp under ⚙. */
const buildMoment = (() => {
  const part = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', ...options }).format(new Date());
  return {
    date: part({ day: '2-digit', month: '2-digit', year: 'numeric' }),
    time: part({ hour: '2-digit', minute: '2-digit', hour12: false }),
  };
})();

/**
 * Writes a literal U+FFFD (in ExcelJS's bundle) as the escape `\uFFFD`. The character can only appear inside string,
 * regex or template literals (or comments), where the escape means the same; some hosts (the claude.ai Artifact)
 * refuse files that contain it.
 */
const escapeReplacementChar = (): Plugin => ({
  name: 'escape-replacement-char',
  // After minification (the minifier would turn the escape back into the character).
  generateBundle(_options, bundle) {
    for (const chunk of Object.values(bundle)) {
      if (chunk.type === 'chunk' && chunk.code.includes('\uFFFD')) chunk.code = chunk.code.replaceAll('\uFFFD', '\\uFFFD');
    }
  },
});

export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(appVersion()),
    __BUILD_DATE__: JSON.stringify(buildMoment.date),
    __BUILD_TIME__: JSON.stringify(buildMoment.time),
  },
  plugins: [react(), escapeReplacementChar()],
  // In development: /api goes to the Python server (npm run api, port 8000).
  server: { proxy: { '/api': 'http://localhost:8000' } },
  build: {
    // ECharts alone is ~510kB minified; ExcelJS (~940kB) is its own chunk, loaded only for demand workbooks.
    chunkSizeWarningLimit: 1000,
    rolldownOptions: {
      output: {
        // Vendor chunks: ECharts (+ zrender) and Mantine each in their own file.
        codeSplitting: {
          groups: [
            { name: 'echarts', test: /node_modules[\\/](echarts|zrender)[\\/]/ },
            { name: 'mantine', test: /node_modules[\\/]@mantine[\\/]/ },
          ],
        },
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
    // `npm run coverage`: a report only, no thresholds (see docs/AUDIT-REMEDIATION-PLAN.md WP-27 for the baseline).
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.ts', 'src/**/*.d.ts', 'src/test-support/**'],
      reporter: ['text-summary', 'lcov'],
    },
  },
});
