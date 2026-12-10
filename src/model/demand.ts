import type { DemandScenario, DemandSeriesPoint, SectorDemand, SubSector } from '../schema';
import { lerpSeries, sumByYear } from './math';
import { SECONDS_PER_YEAR } from './units';
import { yearRange } from './years';

/** The demand of one sector in one year: energy (J) and peak (W). */
export interface DemandPoint {
  year: number;
  sector: string;
  energy: number;
  peak: number;
}

const logistic = (t: number, k: number, mid: number) => 1 / (1 + Math.exp(-k * (t - mid)));

/** A demand carrier in a yearly series. */
export type SeriesCarrier = 'electricity' | 'fuels' | 'gas';

/**
 * The value of a yearly series in a year (J): linear between its points (sorted by year), flat outside them.
 */
export function seriesAt(series: DemandSeriesPoint[], year: number, carrier: SeriesCarrier): number {
  return lerpSeries(series, year, (p) => p[carrier]);
}

/**
 * The electricity demand of one sector in a given year (J).
 * - linear: constant growth (a fraction of the base year).
 * - exp: compound interest.
 * - s: a logistic curve that starts at the base value and reaches the same value as exp at the horizon year,
 *   with its inflection at sMidYear (default: the middle of the period).
 * Efficiency is applied last, as a cumulative reduction of efficiencyRate per year.
 */
export function sectorEnergy(sector: SectorDemand, year: number, baseYear: number, horizonYear: number): number {
  if (sector.series) {
    // A yearly series from a file: its value, times the growth curve of a unit base (1 when the rate is 0).
    const { series, ...rest } = sector;
    return seriesAt(series, year, 'electricity') * sectorEnergy({ ...rest, baseEnergy: 1 }, year, baseYear, horizonYear);
  }
  const t = Math.max(0, year - baseYear);
  const g = sector.growthRate;
  let value: number;
  switch (sector.curve) {
    case 'linear':
      value = sector.baseEnergy * (1 + g * t);
      break;
    case 'exp':
      value = sector.baseEnergy * Math.pow(1 + g, t);
      break;
    case 's': {
      const T = Math.max(1, horizonYear - baseYear);
      const target = sector.baseEnergy * Math.pow(1 + g, T);
      const mid = (sector.sMidYear ?? baseYear + T / 2) - baseYear;
      const k = 10 / T;
      const l0 = logistic(0, k, mid);
      const lT = logistic(T, k, mid);
      const f = lT === l0 ? t / T : (logistic(t, k, mid) - l0) / (lT - l0);
      value = sector.baseEnergy + (target - sector.baseEnergy) * f;
      break;
    }
  }
  const efficiency = Math.pow(1 - sector.efficiencyRate, t);
  return Math.max(0, value * efficiency);
}

/**
 * Electricity of a sub-sector in a year (J): its own series if it has one, else its share of the sector's base, on the
 * same curve, with its own growth rate (or the sector's). A sub-sector without a series under a sector with one takes
 * its share of the sector's series.
 */
export function subSectorEnergy(
  sector: SectorDemand,
  sub: SubSector,
  year: number,
  baseYear: number,
  horizonYear: number,
): number {
  const growthRate = sub.growthRate ?? sector.growthRate;
  if (sub.series) return sectorEnergy({ ...sector, series: sub.series, growthRate }, year, baseYear, horizonYear);
  if (sector.series) return sub.elecShare * sectorEnergy({ ...sector, growthRate }, year, baseYear, horizonYear);
  return sectorEnergy({ ...sector, baseEnergy: sector.baseEnergy * sub.elecShare, growthRate }, year, baseYear, horizonYear);
}

/**
 * A sector's electricity in a year (J): the sum of its sub-sectors if it has any, else by the sector itself. When the sub-sectors cover the whole base
 * (shares that sum to 1) and have no growth of their own, the result equals the sector without a breakdown.
 */
export function sectorTotalEnergy(sector: SectorDemand, year: number, baseYear: number, horizonYear: number): number {
  if (!sector.subSectors?.length) return sectorEnergy(sector, year, baseYear, horizonYear);
  return sector.subSectors.reduce((a, sub) => a + subSectorEnergy(sector, sub, year, baseYear, horizonYear), 0);
}

/** The demand of one sub-sector in one year. */
export interface SubSectorPoint {
  year: number;
  sector: string;
  subSector: string;
  energy: number;
  peak: number;
}

/** The electricity of each sub-sector in each year (for the broken-down chart and the OSeMOSYS model). */
export function projectSubSectors(scenario: DemandScenario): SubSectorPoint[] {
  const out: SubSectorPoint[] = [];
  for (const year of yearRange(scenario.baseYear, scenario.horizonYear)) {
    for (const s of scenario.sectors) {
      for (const sub of s.subSectors ?? []) {
        const energy = subSectorEnergy(s, sub, year, scenario.baseYear, scenario.horizonYear);
        out.push({ year, sector: s.key, subSector: sub.key, energy, peak: peakFromEnergy(energy, s.loadFactor) });
      }
    }
  }
  return out;
}

/** Peak (W) of an annual energy (J) at a load factor: E / (year × load factor); 0 for a load factor that is not positive. */
export function peakFromEnergy(energy: number, loadFactor: number): number {
  if (!(loadFactor > 0)) return 0;
  return energy / (SECONDS_PER_YEAR * loadFactor);
}

/** The demand of each sector in each year, from the base year to the horizon year (J, and peak by the load factor). */
export function projectDemand(scenario: DemandScenario): DemandPoint[] {
  const out: DemandPoint[] = [];
  for (const year of yearRange(scenario.baseYear, scenario.horizonYear)) {
    for (const s of scenario.sectors) {
      const energy = sectorTotalEnergy(s, year, scenario.baseYear, scenario.horizonYear);
      out.push({ year, sector: s.key, energy, peak: peakFromEnergy(energy, s.loadFactor) });
    }
  }
  return out;
}

/** The total demand of one year. */
export interface DemandTotal {
  year: number;
  /** J */
  energy: number;
  /** The sum of the sectors' peaks (W): a conservative assumption that all the peaks coincide. */
  peak: number;
}

/** Sums the sectors into an annual total, sorted by year. */
export function demandTotals(points: DemandPoint[]): DemandTotal[] {
  const byYear = sumByYear(
    points,
    (p): DemandTotal => ({ year: p.year, energy: 0, peak: 0 }),
    (t, p) => {
      t.energy += p.energy;
      t.peak += p.peak;
    },
  );
  return [...byYear.values()].sort((a, b) => a.year - b.year);
}
