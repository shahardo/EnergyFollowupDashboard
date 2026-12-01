/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';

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
  plugins: [react(), escapeReplacementChar()],
  // בפיתוח: /api עובר לשרת ה-Python (npm run api, פורט 8000).
  server: { proxy: { '/api': 'http://localhost:8000' } },
  build: {
    // ECharts alone is ~510kB minified; ExcelJS (~940kB) is its own chunk, loaded only for demand workbooks.
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks: {
          echarts: ['echarts/core', 'echarts/charts', 'echarts/components', 'echarts/renderers', 'zrender'],
          mantine: ['@mantine/core', '@mantine/hooks', '@mantine/notifications'],
        },
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
  },
});
