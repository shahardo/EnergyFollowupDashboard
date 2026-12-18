/**
 * Levelised cost of energy (LCOE) of a supply source: what one MWh from a new plant costs over its life, in the money of
 * its build year, at the model's discount rate (docs/OPTIMISE-ASSUMPTIONS-PLAN.md, section 3). A screening estimate: the
 * OSeMOSYS solver decides by marginal system cost (capacity credit, hourly profile, build caps), not by LCOE.
 *
 * All inputs are SI as stored (capitalCost $/W, fixedCost $/W/yr, variableCost $/J, emissionFactor kg/J, prices $/J and
 * $/kg); the results are $/MWh. Python twin: backend/energy_model/lcoe.py (same names in snake_case, same goldens).
 */
import type { SupplyScenario, SupplySource } from '../schema';
import { FIRM_CREDIT_MIN } from './constants';
import { lerpSeries } from './math';
import { J_PER_MWH, SECONDS_PER_YEAR } from './units';

/** A carbon price path: $ per kg CO₂eq at anchor years, linear between them, flat after the last, 0 before the first. */
export interface CarbonPath {
  points: { year: number; price: number }[];
}

/** The system assumptions an LCOE needs. */
export interface LcoeSystem {
  /** Real discount rate (fraction). */
  discountRate: number;
  /** Fuel price by commodity ($ per J of fuel), in the base year. */
  fuelPrices: Record<string, number>;
  /**
   * Fuels whose price changes over time: a path in $ per J (same shape as the carbon path; the first point's price
   * holds before it, the last after it). A fuel without a path costs `fuelPrices` throughout.
   */
  fuelPaths?: Record<string, CarbonPath>;
  /** Carbon price ($/kg). */
  carbonPrice: CarbonPath;
}

/** The parts of an LCOE ($/MWh): they add up to it. */
export interface LcoeParts {
  capex: number;
  fixed: number;
  variable: number;
  fuel: number;
  carbon: number;
}

/** One source's LCOE result. */
export interface LcoeResult {
  /** $/MWh. */
  lcoe: number;
  parts: LcoeParts;
  /** The year the plant is assumed built (costs are discounted to it). */
  buildYear: number;
  /** The capacity factor the energy is counted at. */
  cf: number;
}

/** Why a source has no LCOE: it gives capacity not energy (storage), or runs on system electricity (green hydrogen). */
export type NoLcoeReason = 'noEnergy' | 'electricity';

/** One row of the LCOE table. */
export interface LcoeRow {
  key: string;
  enabled: boolean;
  buildYear: number;
  cf: number;
  /** Set when there is no LCOE (and no running cost). */
  unavailable?: NoLcoeReason;
  /** $/MWh. */
  lcoe?: number;
  parts?: LcoeParts;
  /** Running cost of an existing plant in the build year ($/MWh). */
  running?: number;
  /**
   * The flat carbon price ($/kg) from which this source's LCOE is no higher than the cheapest enabled firm emitting
   * source's: 0 when it already is (the competitor itself included). Missing: no such competitor, or never.
   */
  breakEven?: number;
}

/** The carbon price ($/kg) in `year`: 0 before the first point, linear between points, the last value after them. */
export function carbonPriceAt(path: CarbonPath, year: number): number {
  return lerpSeries(path.points, year, (p) => p.price, 'zero');
}

/** A flat carbon price ($/kg) from `fromYear` on. */
export const flatCarbon = (price: number, fromYear: number): CarbonPath => ({ points: [{ year: fromYear, price }] });

/** The first year a source can be built: the later of the base year and its `earliestYear`. */
export const defaultBuildYear = (source: SupplySource, baseYear: number): number =>
  Math.max(baseYear, source.earliestYear ?? baseYear);

/**
 * The capital cost ($ per W) of capacity built in `year`: `capitalCost × max(capexFloor, (1 + capexTrend)^(year − baseYear))`.
 * Years up to the base year, and a source with no trend, cost `capitalCost` as is. Only the build year matters: a plant
 * keeps the cost it was built at. Python twin: `capex_at`.
 */
export function capexAt(source: SupplySource, year: number, baseYear: number): number {
  const base = source.capitalCost ?? 0;
  const trend = source.capexTrend ?? 0;
  if (!trend || year <= baseYear) return base;
  return base * Math.max(source.capexFloor ?? 0, (1 + trend) ** (year - baseYear));
}

/** The price of a fuel ($/J) in `year`: its path if it has one (first price before it), else the base-year price. */
export function fuelPriceAt(system: LcoeSystem, commodity: string, year: number): number {
  const path = system.fuelPaths?.[commodity];
  if (!path || path.points.length === 0) return system.fuelPrices[commodity] ?? 0;
  return year < path.points[0]!.year ? path.points[0]!.price : carbonPriceAt(path, year);
}

/** The fuel cost of one J of output ($/J) in `year`: price of the input fuel over the efficiency; 0 without an input fuel. */
function fuelPerJ(source: SupplySource, system: LcoeSystem, year: number): number {
  if (!source.inputFuel) return 0;
  const efficiency = source.efficiency ?? 1;
  return efficiency > 0 ? fuelPriceAt(system, source.inputFuel, year) / efficiency : 0;
}

/**
 * The LCOE of a plant built in `buildYear` (default: the first possible year), per W of installed power:
 * capex at t = 0 (the cost of that build year, see `capexAt`), then for t = 1..life fixed cost plus energy × (variable + fuel + CO₂), all discounted, over the
 * discounted energy. A source with no input fuel pays no fuel; one that runs on Electricity has no LCOE (the system's
 * electricity cost is unknown before a run). Returns null for those, for a source with no life or no output, and for
 * a fuel-burning source whose efficiency is not positive.
 */
export function lcoe(
  source: SupplySource,
  system: LcoeSystem,
  baseYear: number,
  buildYear: number = defaultBuildYear(source, baseYear),
): LcoeResult | null {
  const life = source.operatingLife;
  const cf = source.capacityFactor;
  if (!life || !(cf > 0) || source.inputFuel === 'Electricity') return null;
  if (source.inputFuel && source.efficiency !== undefined && !(source.efficiency > 0)) return null; // burns fuel, makes nothing
  const r = system.discountRate;
  const energy = SECONDS_PER_YEAR * cf; // J per W per year
  const ef = source.emissionFactor ?? 0;
  let discounted = 0; // Σ (1+r)^-t
  let carbonWeighted = 0; // Σ (1+r)^-t × carbon price
  let fuelWeighted = 0; // Σ (1+r)^-t × fuel cost per J of output
  for (let t = 1; t <= life; t++) {
    const df = (1 + r) ** -t;
    discounted += df;
    carbonWeighted += df * carbonPriceAt(system.carbonPrice, buildYear + t);
    fuelWeighted += df * fuelPerJ(source, system, buildYear + t);
  }
  const den = discounted * energy;
  const parts: LcoeParts = {
    capex: (capexAt(source, buildYear, baseYear) / den) * J_PER_MWH,
    fixed: (((source.fixedCost ?? 0) * discounted) / den) * J_PER_MWH,
    variable: (source.variableCost ?? 0) * J_PER_MWH,
    fuel: (fuelWeighted / discounted) * J_PER_MWH,
    carbon: ((ef * carbonWeighted) / discounted) * J_PER_MWH,
  };
  const total = parts.capex + parts.fixed + parts.variable + parts.fuel + parts.carbon;
  return { lcoe: total, parts, buildYear, cf };
}

/** The running cost ($/MWh) of an existing plant in `year`: variable + fuel + CO₂, no capex. Null as for `lcoe`. */
export function runningCost(source: SupplySource, system: LcoeSystem, year: number): number | null {
  if (!source.operatingLife || !(source.capacityFactor > 0) || source.inputFuel === 'Electricity') return null;
  const perJ =
    (source.variableCost ?? 0) +
    fuelPerJ(source, system, year) +
    (source.emissionFactor ?? 0) * carbonPriceAt(system.carbonPrice, year);
  return perJ * J_PER_MWH;
}

/** The upper end of the break-even search ($/kg; 1 = $1000 per tonne). */
const BREAK_EVEN_MAX = 1;
const BISECTION_STEPS = 100;

/**
 * The flat carbon price ($/kg, from `buildYear` on) at which `source` and `competitor` have the same LCOE, found by
 * bisection (the difference falls linearly with the price when the source emits less). Null when the source is not
 * costlier at price 0, emits no less than the competitor, is not cheaper even at $1000/t, or either has no LCOE.
 */
export function breakEvenCarbon(
  source: SupplySource,
  competitor: SupplySource,
  system: LcoeSystem,
  baseYear: number,
  buildYear: number = defaultBuildYear(source, baseYear),
): number | null {
  if ((source.emissionFactor ?? 0) >= (competitor.emissionFactor ?? 0)) return null;
  const diff = (price: number): number | null => {
    const s = { ...system, carbonPrice: flatCarbon(price, buildYear) };
    const a = lcoe(source, s, baseYear, buildYear);
    const b = lcoe(competitor, s, baseYear, buildYear);
    return a && b ? a.lcoe - b.lcoe : null;
  };
  const d0 = diff(0);
  const d1 = diff(BREAK_EVEN_MAX);
  if (d0 === null || d1 === null || d0 <= 0 || d1 > 0) return null;
  let lo = 0;
  let hi = BREAK_EVEN_MAX;
  for (let i = 0; i < BISECTION_STEPS; i++) {
    const mid = (lo + hi) / 2;
    if ((diff(mid) as number) > 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * The LCOE table of a supply scenario: one row per source, in scenario order. `outputs` maps a source key to what it
 * produces (the catalogue's `output`; `none` = storage: no LCOE). Break-even prices are against the cheapest enabled
 * firm source (capacity credit ≥ FIRM_CREDIT_MIN) that emits CO₂, at the system's carbon path. Every plant is built in
 * its first possible year, or in `fromYear` when that is later (so a falling capital cost shows in the LCOE).
 */
export function lcoeTable(
  supply: SupplyScenario,
  system: LcoeSystem,
  baseYear: number,
  outputs: Record<string, string | undefined>,
  fromYear?: number,
): LcoeRow[] {
  const rows: LcoeRow[] = supply.sources.map((s) => {
    const buildYear = Math.max(defaultBuildYear(s, baseYear), fromYear ?? 0);
    const row: LcoeRow = { key: s.key, enabled: s.enabled, buildYear, cf: s.capacityFactor };
    if (outputs[s.key] === 'none') {
      row.unavailable = 'noEnergy';
      return row;
    }
    const res = lcoe(s, system, baseYear, buildYear);
    if (!res) {
      row.unavailable = 'electricity';
      return row;
    }
    row.lcoe = res.lcoe;
    row.parts = res.parts;
    row.running = runningCost(s, system, buildYear) ?? undefined;
    return row;
  });
  // The cheapest enabled firm source that emits CO₂ (the first one on a tie).
  const comp = supply.sources.reduce<{ source: SupplySource; lcoe: number } | null>((best, s, i) => {
    const v = rows[i]!.lcoe;
    if (v === undefined || !s.enabled || s.capacityCredit < FIRM_CREDIT_MIN || !((s.emissionFactor ?? 0) > 0)) return best;
    return !best || v < best.lcoe ? { source: s, lcoe: v } : best;
  }, null);
  if (comp) {
    supply.sources.forEach((s, i) => {
      const v = rows[i]!.lcoe;
      if (v === undefined) return;
      if (s.key === comp.source.key || v <= comp.lcoe) {
        rows[i]!.breakEven = 0;
        return;
      }
      const be = breakEvenCarbon(s, comp.source, system, baseYear, rows[i]!.buildYear);
      if (be !== null) rows[i]!.breakEven = be;
    });
  }
  return rows;
}
