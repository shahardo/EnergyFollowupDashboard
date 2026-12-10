import type { TrilemmaScore } from '../schema';
import { clamp } from './math';

export type { TrilemmaScore } from '../schema';

/** The three trilemma axes, in drawing order. */
export const TRILEMMA_AXES = ['security', 'affordability', 'sustainability'] as const;
/** One trilemma axis. */
export type TrilemmaAxis = (typeof TRILEMMA_AXES)[number];
/** The maximum score on each axis: the outer triangle. */
const TRILEMMA_MAX = 10;

/** The direction of each axis in degrees (0 = right, counter-clockwise): security up, then the two bottom vertices. */
const AXIS_ANGLE: Record<TrilemmaAxis, number> = { security: 90, affordability: 210, sustainability: 330 };

/** A point on an axis: value on a 0..10 scale, in SVG (y axis downward), around the centre (cx, cy) with radius r. */
export function axisPoint(axis: TrilemmaAxis, value: number, cx: number, cy: number, r: number): [number, number] {
  const a = (AXIS_ANGLE[axis] * Math.PI) / 180;
  const k = (clamp(value, 0, TRILEMMA_MAX) / TRILEMMA_MAX) * r;
  return [cx + k * Math.cos(a), cy - k * Math.sin(a)];
}

/** The three vertices of the score triangle. */
export function trianglePoints(s: TrilemmaScore, cx: number, cy: number, r: number): [number, number][] {
  return TRILEMMA_AXES.map((ax) => axisPoint(ax, s[ax], cx, cy, r));
}

/** A simple weighted score (the mean of the three axes, 0..10). */
export const trilemmaMean = (s: TrilemmaScore) => (s.security + s.affordability + s.sustainability) / 3;

/** The hue of channel i out of n: evenly spaced on the colour wheel. */
export const trilemmaHue = (i: number, n: number) => (n > 0 ? Math.round((i * 360) / n + 210) % 360 : 210);

/**
 * A colour by feasibility: at full feasibility a saturated colour; as feasibility falls, saturation falls and lightness rises,
 * toward light gray. Returns hsl().
 */
export function feasibilityColor(hue: number, feasibility: number, lightnessShift = 0): string {
  const f = clamp(feasibility, 0, 1);
  const s = 72 * f;
  const l = 48 + (80 - 48) * (1 - f) + lightnessShift;
  return `hsl(${hue} ${s.toFixed(0)}% ${Math.min(96, l).toFixed(0)}%)`;
}

/** The pyramid colours (solid: feasibility is encoded in height, not in colour): the title, the outlines, and a face by light intensity 0..1. */
export const pyramidColors = (hue: number) => ({
  main: `hsl(${hue} 62% 46%)`,
  edge: `hsl(${hue} 55% 26%)`,
  face: (light: number) => `hsl(${hue} 62% ${(28 + 40 * light).toFixed(0)}%)`,
});
