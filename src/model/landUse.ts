import type { SupplyScenario, SupplySource } from '../schema';
import { sourceCapacity } from './supply';

/** The land a source occupies in one year (m²). */
export interface LandPoint {
  year: number;
  source: string;
  area: number;
}

/**
 * The land footprint (m² per W) of capacity built in `year`: the source's base-year `landUse`, falling by
 * `landUseImprovement` every year after `baseYear` (denser panels, better layouts). No `landUse` = 0.
 */
export function landFootprint(
  source: Pick<SupplySource, 'landUse' | 'landUseImprovement'>,
  year: number,
  baseYear: number,
): number {
  return (source.landUse ?? 0) * (1 - (source.landUseImprovement ?? 0)) ** Math.max(0, year - baseYear);
}

/**
 * The land each source occupies in each of `years` (m²). Capacity keeps the footprint of the year it was built: the
 * base-year fleet has the base-year footprint, every increase in installed power adds its power × that year's
 * (improved) footprint, and a decrease (a retirement, an enabled flag turned off) removes land in proportion.
 * The first year of `years` is the base year; the series is walked year by year, so `years` may skip years.
 */
export function computeLandUse(scenario: SupplyScenario, years: number[]): LandPoint[] {
  if (years.length === 0) return [];
  const base = Math.min(...years);
  const last = Math.max(...years);
  const wanted = new Set(years);
  const byYear = new Map<number, LandPoint[]>(years.map((y) => [y, []]));
  for (const s of scenario.sources) {
    let prev = sourceCapacity(s, base);
    let area = prev * landFootprint(s, base, base);
    for (let year = base; year <= last; year++) {
      if (year > base) {
        const power = sourceCapacity(s, year);
        area = power >= prev ? area + (power - prev) * landFootprint(s, year, base) : prev > 0 ? area * (power / prev) : 0;
        prev = power;
      }
      if (wanted.has(year)) byYear.get(year)!.push({ year, source: s.key, area });
    }
  }
  return years.flatMap((y) => byYear.get(y)!);
}

/** A year's land use (m²): the total and the part occupied by PV (the sources with the `solar` availability profile). */
export interface LandTotal {
  total: number;
  pv: number;
}

/** The total land use of `year` (m²) and its PV part, from the points `computeLandUse` gave. */
export function landTotalAt(scenario: SupplyScenario, points: LandPoint[], year: number): LandTotal {
  const pvKeys = new Set(scenario.sources.filter((s) => s.profile === 'solar').map((s) => s.key));
  let total = 0;
  let pv = 0;
  for (const p of points) {
    if (p.year !== year) continue;
    total += p.area;
    if (pvKeys.has(p.source)) pv += p.area;
  }
  return { total, pv };
}
