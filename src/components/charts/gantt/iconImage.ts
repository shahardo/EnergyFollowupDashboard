import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { hasSourceIcon, SourceIcon } from '../../optimize/SourceIcon';

/** The page's ink colour in each scheme (`--ink` in `theme/tokens.css`), the icon's dark end. */
const INK = { light: '#2b2754', dark: '#ebe9ff' };

/** `#rrggbb` to its channels, or null for any other colour notation. */
function parseHex(color: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** `color` mixed with `into` at `share` (0..1 of `color`), like CSS `color-mix` in sRGB; `color` itself if either isn't `#rrggbb`. */
export function mixHex(color: string, into: string, share: number): string {
  const a = parseHex(color);
  const b = parseHex(into);
  if (!a || !b) return color;
  const ch = (i: number) => Math.round(a[i]! * share + b[i]! * (1 - share));
  return `#${[0, 1, 2].map((i) => ch(i).toString(16).padStart(2, '0')).join('')}`;
}

const cache = new Map<string, string>();

/** The SVG markup of a source glyph, rendered into a detached element (react-dom/server would add a large chunk to the main bundle). */
function glyphMarkup(sourceKey: string, size: number): string {
  const host = document.createElement('div');
  const root = createRoot(host);
  flushSync(() => root.render(createElement(SourceIcon, { sourceKey, size })));
  const html = host.innerHTML;
  root.unmount();
  return html;
}

/**
 * The source's icon tile as an SVG data URL, for the canvas (the Gantt's KPI box): the line glyph on a light tile of the
 * channel's colour, like `controls/ItemIcon`, with the colours resolved (a canvas image has no CSS variables or
 * `currentColor`). `surface` is the colour the tile sits on. Null when the key has no glyph (the caller keeps the square).
 */
export function iconDataUrl(sourceKey: string, color: string, surface: string, dark: boolean, size: number): string | null {
  if (!hasSourceIcon(sourceKey)) return null;
  const id = [sourceKey, color, surface, dark, size].join('|');
  const hit = cache.get(id);
  if (hit) return hit;
  const glyph = Math.round(size * 0.68);
  const at = (size - glyph) / 2;
  const stroke = mixHex(color, dark ? INK.dark : INK.light, 0.7);
  const inner = glyphMarkup(sourceKey, glyph)
    .replaceAll('currentColor', stroke)
    .replace('<svg ', `<svg x="${at}" y="${at}" `);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
    `<rect width="${size}" height="${size}" rx="${Math.round(size * 0.32)}" fill="${mixHex(color, surface, 0.24)}"/>${inner}</svg>`;
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  cache.set(id, url);
  return url;
}
