import type { SupplyScenario } from '../schema';
import type { DemandTotal } from './demand';
import { sumByYear } from './math';
import type { SupplyPoint } from './supply';

/** The gap between demand and supply in one year: energy (J), peak (W) and the renewable share (fractions). */
export interface GapPoint {
  year: number;
  demandEnergy: number;
  supplyEnergy: number;
  /** Demand minus supply, only when positive. */
  gapEnergy: number;
  /** Energy coverage (a fraction; 1 = full). */
  coverage: number;
  peakDemand: number;
  firmPower: number;
  peakGap: number;
  /** Peak coverage (a fraction). */
  peakCoverage: number;
  /** The renewable share of generation (a fraction). */
  renewableShare: number;
}

const EMPTY_YEAR = { energy: 0, firm: 0, renewable: 0 };

const share = (part: number, whole: number) => (whole > 0 ? part / whole : 1);

/**
 * Compares net demand with supply in each year: energy against generation, and peak against firm power.
 * The coverage of a year with no demand is 1. The renewable share is by each source's renewable field.
 */
export function computeGap(demand: DemandTotal[], supply: SupplyPoint[], scenario: SupplyScenario): GapPoint[] {
  const renewable = new Set(scenario.sources.filter((s) => s.renewable).map((s) => s.key));
  // The supply sums by year, in one pass over all the points.
  const byYear = sumByYear(
    supply,
    () => ({ energy: 0, firm: 0, renewable: 0 }),
    (t, p) => {
      t.energy += p.energy;
      t.firm += p.firmPower;
      if (renewable.has(p.source)) t.renewable += p.energy;
    },
  );
  return demand.map((d) => {
    const { energy: supplyEnergy, firm: firmPower, renewable: renewableEnergy } = byYear.get(d.year) ?? EMPTY_YEAR;
    return {
      year: d.year,
      demandEnergy: d.energy,
      supplyEnergy,
      gapEnergy: Math.max(0, d.energy - supplyEnergy),
      coverage: share(supplyEnergy, d.energy),
      peakDemand: d.peak,
      firmPower,
      peakGap: Math.max(0, d.peak - firmPower),
      peakCoverage: share(firmPower, d.peak),
      renewableShare: supplyEnergy > 0 ? renewableEnergy / supplyEnergy : 0,
    };
  });
}
