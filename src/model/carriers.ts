import type { DemandScenario, SectorDemand, SourceRule, SupplySource } from '../schema';
import { seriesAt, type DemandPoint } from './demand';
import type { SupplyPoint } from './supply';
import { applyMeasures, type MeasuredTotal } from './measures';
import { fuelShareAt } from './rules';

/** The non-electric demand of one sector in one year (J final energy, before efficiency and saving). */
export interface NonElectricPoint {
  year: number;
  sector: string;
  fuels: number;
  gas: number;
}

/**
 * Non-electric demand of every sector in every year: the base value at its yearly growth rate (compounded), minus the
 * fuel that electrification replaces: electrifyOffset × (the sector's electricity in the year − in the base year),
 * floored at 0. A sector with a yearly series takes its fuels and gas from it, times the growth rate as an adjustment.
 * `demandPoints` is the electricity demand by sector (projectDemand).
 */
export function projectNonElectric(demand: DemandScenario, demandPoints: DemandPoint[]): NonElectricPoint[] {
  const elec = new Map(demandPoints.map((p) => [`${p.sector}|${p.year}`, p.energy]));
  const out: NonElectricPoint[] = [];
  for (const s of demand.sectors) {
    const ne = s.nonElectric;
    if (!ne) continue;
    const e0 = elec.get(`${s.key}|${demand.baseYear}`) ?? 0;
    for (let year = demand.baseYear; year <= demand.horizonYear; year++) {
      const grow = Math.pow(1 + ne.growthRate, year - demand.baseYear);
      if (s.series) {
        // A yearly series already holds the electrification: no offset, the growth rate is an extra adjustment.
        const fuels = seriesAt(s.series, year, 'fuels') * grow;
        out.push({ year, sector: s.key, fuels, gas: seriesAt(s.series, year, 'gas') * grow });
        continue;
      }
      const displaced = (ne.electrifyOffset ?? 0) * Math.max(0, (elec.get(`${s.key}|${year}`) ?? 0) - e0);
      out.push({ year, sector: s.key, fuels: Math.max(0, ne.fuels * grow - displaced), gas: ne.gas * grow });
    }
  }
  return out;
}

/** Whether the sector has non-electric demand. */
export const hasNonElectric = (s: SectorDemand): boolean =>
  !!s.nonElectric && (s.nonElectric.fuels > 0 || s.nonElectric.gas > 0);

/** The non-electric demand in each year, after efficiency and saving (the same fractions as for electricity), by carrier: fuels and direct gas. */
export interface NonElectricMeasured {
  fuels: MeasuredTotal[];
  gas: MeasuredTotal[];
}

/**
 * Sums the non-electric demand of the sectors that pass `include` and applies the scenario's reductions to it.
 * The peak fields are always 0: fuels have no electric peak.
 */
export function measureNonElectric(
  demand: DemandScenario,
  points: NonElectricPoint[],
  years: number[],
  include: (sector: string) => boolean = () => true,
): NonElectricMeasured {
  const fuels = new Map<number, number>();
  const gas = new Map<number, number>();
  for (const p of points) {
    if (!include(p.sector)) continue;
    fuels.set(p.year, (fuels.get(p.year) ?? 0) + p.fuels);
    gas.set(p.year, (gas.get(p.year) ?? 0) + p.gas);
  }
  const measure = (m: Map<number, number>) =>
    applyMeasures(
      years.map((year) => ({ year, energy: m.get(year) ?? 0, peak: 0 })),
      demand.measures,
      demand.baseYear,
      demand.horizonYear,
    );
  return { fuels: measure(fuels), gas: measure(gas) };
}

/** The parts of fuel demand in a year: clean fuels, hydrogen, and the rest fossil. They sum to 1. */
export interface FuelShares {
  importClean: number;
  hydrogenImport: number;
  importFossil: number;
}

/** The rules of the two fuel bands that carry a share (clean fuels, hydrogen); a band without a rule has no share. */
export interface FuelRules {
  importClean?: SourceRule;
  hydrogenImport?: SourceRule;
}

/** The fuel bands' rules of a scenario's sources. */
export const fuelRulesOf = (sources: SupplySource[]): FuelRules => ({
  importClean: sources.find((s) => s.key === 'importClean')?.rule,
  hydrogenImport: sources.find((s) => s.key === 'hydrogenImport')?.rule,
});

/**
 * The fuel mix in a year: clean fuels and hydrogen follow their sources' rules (`fuelShareAt`: a ramp from their start
 * year to their share at the horizon); fossil-fuel import fills the rest. If clean and hydrogen together exceed 1 they are
 * scaled down by the same factor.
 */
export function fuelShares(year: number, rules: FuelRules): FuelShares {
  let clean = fuelShareAt(rules.importClean, year);
  let hydrogen = fuelShareAt(rules.hydrogenImport, year);
  const sum = clean + hydrogen;
  if (sum > 1) {
    clean /= sum;
    hydrogen /= sum;
  }
  return { importClean: clean, hydrogenImport: hydrogen, importFossil: Math.max(0, 1 - clean - hydrogen) };
}

/** The fuel source keys, bottom to top in the stack. */
export const FUEL_KEYS = ['importClean', 'hydrogenImport', 'importFossil'] as const;

/** Whether a source key is one of the fuel bands (`FUEL_KEYS`): the key a power plant and a fuel band can share. */
export const isFuelBand = (key: string): boolean => (FUEL_KEYS as readonly string[]).includes(key);

/**
 * The fuel sources that supply fuel demand (net, J per year) by the year's mix (fuelShares).
 * In the form of a SupplyPoint (power and firmPower always 0), so the supply chart converts them like any source.
 */
export function fuelSupplyPoints(
  fuels: { year: number; energy: number }[],
  rules: FuelRules,
): SupplyPoint[] {
  return fuels.flatMap(({ year, energy }) => {
    const shares = fuelShares(year, rules);
    return FUEL_KEYS.map((source) => ({ year, source, power: 0, energy: energy * shares[source], firmPower: 0 }));
  });
}
