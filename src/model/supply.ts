import type { CapacityPoint, SupplyScenario, SupplySource } from '../schema';
import { lerpSeries, pchip, roundEditedPower } from './math';
import { energyOf } from './units';

/** The output of one source in one year: installed power (W), energy (J) and firm power (W). */
export interface SupplyPoint {
  year: number;
  source: string;
  power: number;
  energy: number;
  firmPower: number;
}

/** Linear interpolation between the anchor points (W). Before the first point and after the last the value is flat. */
export function interpolateCapacity(points: CapacityPoint[], year: number): number {
  // The points are almost always sorted already (setCapacityAt sorts); a copy is sorted only when needed.
  const isSorted = points.every((p, i) => i === 0 || points[i - 1]!.year <= p.year);
  return lerpSeries(isSorted ? points : [...points].sort((a, b) => a.year - b.year), year, (p) => p.power);
}

/** A source's installed power in a given year (W), after the participation flag and the retirement year. */
export function sourceCapacity(source: SupplySource, year: number): number {
  if (!source.enabled) return 0;
  if (source.retireYear !== undefined && year >= source.retireYear) return 0;
  return interpolateCapacity(source.capacity, year);
}

/** Energy = W × CF × year, and firm power = W × capacityCredit. */
export function computeSupply(scenario: SupplyScenario, years: number[]): SupplyPoint[] {
  const out: SupplyPoint[] = [];
  for (const year of years) {
    for (const s of scenario.sources) {
      const power = sourceCapacity(s, year);
      out.push({
        year,
        source: s.key,
        power,
        energy: energyOf(power, s.capacityFactor),
        firmPower: power * s.capacityCredit,
      });
    }
  }
  return out;
}

/** Sets the power (W) in a given year: updates the year's anchor point, or adds one. The other points do not change. */
export function setCapacityAt(points: CapacityPoint[], year: number, power: number): CapacityPoint[] {
  const exists = points.some((p) => p.year === year);
  const next = exists ? points.map((p) => (p.year === year ? { year, power } : p)) : [...points, { year, power }];
  return next.sort((a, b) => a.year - b.year);
}

/**
 * Sets the power (W) at one of the panel's visible years, and re-derives the anchors in between that the panel does not
 * show (the yearly points of a rule curve): their values come from the monotone cubic (PCHIP) through the visible years'
 * values (the edited one, and the others as they are now), so they never overshoot the visible values around them.
 * Visible years that have an anchor, and anchors outside the visible range, keep their values; a hidden value is
 * rounded to the power step. UI editing helper (the engines don't use it).
 */
export function setAnchorSmooth(
  points: CapacityPoint[],
  visibleYears: number[],
  year: number,
  power: number,
): CapacityPoint[] {
  if (visibleYears.length === 0) return setCapacityAt(points, year, power);
  const ys = visibleYears.map((y) => (y === year ? power : interpolateCapacity(points, y)));
  const visible = new Set(visibleYears);
  const first = visibleYears[0];
  const last = visibleYears[visibleYears.length - 1];
  const next = points.map((p) => {
    if (p.year === year) return { year, power };
    if (visible.has(p.year) || p.year < first! || p.year > last!) return p;
    return { year: p.year, power: roundEditedPower(pchip(visibleYears, ys, p.year)) };
  });
  if (!points.some((p) => p.year === year)) next.push({ year, power });
  return next.sort((a, b) => a.year - b.year);
}

/** The spacing (years) of the stored anchor years the source panels show (2025, 2030, … to the horizon). */
export const ANCHOR_STEP_YEARS = 5;

/** The anchor years the panels show: every `ANCHOR_STEP_YEARS` from `minYear` to `maxYear`. */
export function anchorYearsOf(minYear: number, maxYear: number): number[] {
  return Array.from({ length: Math.floor((Math.max(maxYear, minYear) - minYear) / ANCHOR_STEP_YEARS) + 1 }, (_, i) => minYear + i * ANCHOR_STEP_YEARS);
}

/**
 * A source's capacity points with its initial power (W, the fleet in the base year) set: the same edit as the first row of
 * the source gear's power tab (`setAnchorSmooth` over the panel's anchor years), so a rule curve's yearly points between
 * the visible years follow smoothly. UI editing helper.
 */
export function setInitialPower(points: CapacityPoint[], baseYear: number, horizonYear: number, power: number): CapacityPoint[] {
  return setAnchorSmooth(points, anchorYearsOf(baseYear, horizonYear), baseYear, power);
}

/** Changes a source slider's value from this year on. */
export const SCALE_FROM_YEAR = 2030;

/**
 * Sets the power in the horizon year to power (W), and multiplies all the anchor points from fromYear to the horizon year by the same ratio
 * (new / old), so the curve's shape is kept. If there is no point at fromYear, one is added (at the interpolated value).
 * Points before fromYear do not change. If the old horizon value is 0 there is no ratio, and only the horizon value is set.
 */
export function scaleCapacityFrom(
  points: CapacityPoint[],
  fromYear: number,
  horizonYear: number,
  power: number,
): CapacityPoint[] {
  const old = interpolateCapacity(points, horizonYear);
  if (old <= 0 || fromYear >= horizonYear || points.length === 0) {
    return setCapacityAt(points, horizonYear, power);
  }
  const factor = power / old;
  let next = setCapacityAt(points, horizonYear, old);
  const firstYear = next[0]!.year;
  if (fromYear > firstYear && !next.some((p) => p.year === fromYear)) {
    next = setCapacityAt(next, fromYear, interpolateCapacity(points, fromYear));
  }
  return next.map((p) =>
    p.year === horizonYear
      ? { year: p.year, power }
      : p.year >= fromYear && p.year < horizonYear
        ? { year: p.year, power: roundEditedPower(p.power * factor) }
        : p,
  );
}
