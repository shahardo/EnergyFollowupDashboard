/**
 * Carbon price paths for the editor (docs/OPTIMISE-ASSUMPTIONS-PLAN.md, section 4.2): a few simple shapes that only
 * *generate points*. The points are what is stored, sent to the server and saved with a run; the shapes are a UI helper
 * (like `setAnchorSmooth` for capacity), so there is no Python twin. Prices are SI ($/kg CO₂eq).
 */
import { carbonPriceAt, type CarbonPath } from './lcoe';

/** A way to generate a carbon price path. `cap` ($/kg) is the price at which a rising path stops and stays flat. */
export type CarbonShape =
  | { kind: 'none' }
  | { kind: 'flat'; startYear: number; price: number }
  | { kind: 'ramp'; startYear: number; price: number; endYear: number; endPrice: number; fromYear?: number }
  | { kind: 'linear'; startYear: number; price: number; perYear: number; cap?: number }
  | { kind: 'percent'; startYear: number; price: number; rate: number; cap?: number };

/** The shapes the editor offers, besides custom points. */
export type CarbonShapeKind = CarbonShape['kind'];

/**
 * The points of a shape through `endYear`. Rising shapes get one point per year (exact for the compounding one) until the
 * cap is reached or `endYear`; after the last point the price stays flat, as everywhere.
 */
export function pathFromShape(shape: CarbonShape, endYear: number): CarbonPath {
  if (shape.kind === 'none') return { points: [] };
  if (shape.kind === 'flat') return { points: [{ year: shape.startYear, price: shape.price }] };
  if (shape.kind === 'ramp') {
    // A straight line between two points (the path interpolates linearly), flat after the end year; with `fromYear`
    // (the base year) the start price also holds from there up to the start year, instead of being 0 before it
    const start = { year: shape.startYear, price: Math.max(0, shape.price) };
    const before = shape.fromYear !== undefined && shape.fromYear < shape.startYear ? [{ year: shape.fromYear, price: start.price }] : [];
    const end = shape.endYear > shape.startYear ? [{ year: shape.endYear, price: Math.max(0, shape.endPrice) }] : [];
    return { points: [...before, start, ...end] };
  }
  const points: CarbonPath['points'] = [];
  for (let y = shape.startYear; y <= Math.max(endYear, shape.startYear); y++) {
    const n = y - shape.startYear;
    const raw = shape.kind === 'linear' ? shape.price + shape.perYear * n : shape.price * (1 + shape.rate) ** n;
    const price = Math.max(0, shape.cap === undefined ? raw : Math.min(raw, shape.cap));
    points.push({ year: y, price });
    if (shape.cap !== undefined && price >= shape.cap) break;
    if (shape.kind === 'linear' ? shape.perYear === 0 : shape.rate === 0 || shape.price === 0) break;
  }
  return { points };
}

/** The anchor years of the custom-points row: every 5 years from the base year to the horizon (and the horizon). */
export function anchorYears(baseYear: number, horizonYear: number): number[] {
  const out: number[] = [];
  for (let y = baseYear; y < horizonYear; y += 5) out.push(y);
  out.push(horizonYear);
  return out;
}

/**
 * The path with the price at one anchor year set; the other anchors keep their current value (read off the path with
 * `priceAt`: the carbon price by default, `cdrPriceAt` for the removal price).
 */
export function setAnchorPrice(
  path: CarbonPath,
  anchors: number[],
  year: number,
  price: number,
  priceAt: (path: CarbonPath, year: number) => number = carbonPriceAt,
): CarbonPath {
  return { points: anchors.map((y) => ({ year: y, price: y === year ? Math.max(0, price) : priceAt(path, y) })) };
}

/**
 * The price of carbon dioxide removal ($/kg) in `year`: the path as for a carbon price, except that before the first
 * point it is the first price (removal is never free). The server's `cdr_price_at`.
 */
export function cdrPriceAt(path: CarbonPath, year: number): number {
  const first = path.points[0];
  return first && year < first.year ? first.price : carbonPriceAt(path, year);
}

/** A path is "none" when it has no point above 0. */
export const isNoCarbon = (path: CarbonPath): boolean => path.points.every((p) => p.price === 0);

/** What a path looks like in one line: none, flat (one price), or rising/changing from one price to another. */
export type CarbonSummary =
  | { kind: 'none' }
  | { kind: 'flat'; price: number }
  | { kind: 'varying'; from: number; to: number; fromYear: number; toYear: number };

/** Summary of a path for the section header and the note: prices in $/kg. */
export function carbonSummary(path: CarbonPath): CarbonSummary {
  if (isNoCarbon(path)) return { kind: 'none' };
  const pts = path.points;
  const first = pts.find((p) => p.price > 0)!;
  const last = pts[pts.length - 1];
  if (pts.every((p) => p.price === first.price)) return { kind: 'flat', price: first.price };
  return { kind: 'varying', from: first.price, to: last!.price, fromYear: first.year, toYear: last!.year };
}

/** Whether two paths are the same points (the store keeps no override that equals the default). */
export const samePath = (a: CarbonPath, b: CarbonPath): boolean =>
  a.points.length === b.points.length &&
  a.points.every((p, i) => p.year === b.points[i]!.year && Math.abs(p.price - b.points[i]!.price) < 1e-12);
