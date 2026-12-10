/** עזרי חישוב קטנים שמשותפים לכמה מודולים במודל. */
import { W_PER_GW, W_PER_MW } from './units';

/** v בתוך הטווח lo..hi. */
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * המיקום היחסי (0..1) של x בין a ל-b, חסום בשני הקצוות.
 * בטווח מנוון (b ≤ a): 1 מ-b והלאה, 0 לפניו.
 */
export function linearShare(x: number, a: number, b: number): number {
  if (b <= a) return x >= b ? 1 : 0;
  return clamp((x - a) / (b - a), 0, 1);
}

/** צעד העיגול של הספק: 0.01 GW (‎1e7 W). */
export const POWER_STEP = 0.01 * W_PER_GW;

/**
 * עיגול הספק (W) כלפי מעלה לצעד של 0.01 GW, עם סובלנות קטנה כדי ש-1.2300000001 GW לא יהפוך ל-1.24.
 * ההשלמה האוטומטית מעגלת כלפי מעלה כדי שהעיגול לא ישאיר פער קטן.
 */
export const roundUpPower = (w: number): number => Math.ceil(w / POWER_STEP - 1e-6) * POWER_STEP + 0; // + 0: never -0

/** עיגול רגיל של הספק (W) לצעד של 0.01 GW. */
export const roundPower = (w: number): number => Math.round(w / POWER_STEP) * POWER_STEP + 0; // + 0: never -0

/** Below this power (W) the editing helpers round to 1 MW instead of 0.01 GW, so MW-scale sources keep their size. */
export const SMALL_POWER = 10 * POWER_STEP;

/**
 * Rounding of a power (W) that the user edits (the slider and the anchor rows): 0.01 GW like `roundPower`, but 1 MW for
 * powers under 0.1 GW, since a 0.01 GW step would turn 7 MW into 10 MW and 4 MW into 0.
 */
export const roundEditedPower = (w: number): number => {
  const step = Math.abs(w) < SMALL_POWER ? W_PER_MW : POWER_STEP;
  return Math.round(w / step) * step + 0;
};

/** עיגול רגיל ל-0.01. */
export const round2 = (v: number): number => Math.round(v * 100) / 100;

/**
 * Monotone piecewise cubic Hermite interpolation (PCHIP, Fritsch-Carlson) through the points (xs[i], ys[i]), xs
 * ascending, evaluated at x. Passes exactly through every point and never overshoots: between two points the curve stays
 * between their values (flat across a plateau), and a local extremum is always at a point. Outside the points it holds
 * the end values. Points with a non-finite coordinate are ignored; no points, or a non-finite x, give 0.
 */
export function pchip(allXs: number[], allYs: number[], x: number): number {
  // Points with a non-finite coordinate are ignored, and a non-finite x gives 0, so a NaN never comes out.
  if (!Number.isFinite(x)) return 0;
  const keep = [...allXs.keys()].filter((i) => Number.isFinite(allXs[i]) && Number.isFinite(allYs[i]));
  const xs = keep.length === allXs.length ? allXs : keep.map((i) => allXs[i]);
  const ys = keep.length === allXs.length ? allYs : keep.map((i) => allYs[i]);
  const n = xs.length;
  if (n === 0) return 0;
  if (n === 1 || x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  const h = xs.slice(1).map((v, k) => v - xs[k]);
  const delta = h.map((hk, k) => (ys[k + 1] - ys[k]) / hk);
  // Slope at each point: 0 at a local extremum, else the weighted harmonic mean of the two neighbouring secants.
  const d = ys.map((_, k) => {
    if (k === 0 || k === n - 1) return 0;
    if (delta[k - 1] * delta[k] <= 0) return 0;
    const w1 = 2 * h[k] + h[k - 1];
    const w2 = h[k] + 2 * h[k - 1];
    return (w1 + w2) / (w1 / delta[k - 1] + w2 / delta[k]);
  });
  // End slopes: three-point formula, kept shape-preserving.
  const endSlope = (h0: number, h1: number, d0: number, d1: number) => {
    let m = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
    if (m * d0 <= 0) m = 0;
    else if (d0 * d1 <= 0 && Math.abs(m) > 3 * Math.abs(d0)) m = 3 * d0;
    return m;
  };
  if (n === 2) {
    d[0] = delta[0];
    d[1] = delta[0];
  } else {
    d[0] = endSlope(h[0], h[1], delta[0], delta[1]);
    d[n - 1] = endSlope(h[n - 2], h[n - 3], delta[n - 2], delta[n - 3]);
  }
  let k = 0;
  while (x > xs[k + 1]) k++;
  const t = (x - xs[k]) / h[k];
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * ys[k] +
    (t3 - 2 * t2 + t) * h[k] * d[k] +
    (-2 * t3 + 3 * t2) * ys[k + 1] +
    (t3 - t2) * h[k] * d[k + 1]
  );
}
