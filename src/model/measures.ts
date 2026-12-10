import type { Measures } from '../schema';
import type { DemandTotal } from './demand';
import { linearShare } from './math';

/** No efficiency and no saving. */
export const NO_MEASURES: Measures = { efficiency: 0, saving: 0 };

/** 0 in the base year, and rising linearly to 1 at the horizon year. */
export const rampShare = (year: number, baseYear: number, horizonYear: number): number =>
  linearShare(year, baseYear, horizonYear);

/** The demand of one year before and after the reductions (J, and peak in W), and the breakdown of the reduction. */
export interface MeasuredTotal {
  year: number;
  grossEnergy: number;
  netEnergy: number;
  grossPeak: number;
  netPeak: number;
  /** The energy (J) that efficiency saves in this year. */
  efficiencyEnergy: number;
  /** The energy (J) that saving saves, after efficiency. */
  savingEnergy: number;
}

/**
 * Subtracts efficiency and saving from the demand. Both reduce energy and peak by the same fraction.
 * The reductions compound multiplicatively, (1 − e)(1 − s): 0.3 and 0.3 give 0.51, not 0.6.
 */
export function applyMeasures(
  totals: DemandTotal[],
  measures: Measures | undefined,
  baseYear: number,
  horizonYear: number,
): MeasuredTotal[] {
  const m = measures ?? NO_MEASURES;
  return totals.map((t) => {
    const r = rampShare(t.year, baseYear, horizonYear);
    const e = m.efficiency * r;
    const s = m.saving * r;
    const afterEff = t.energy * (1 - e);
    const net = afterEff * (1 - s);
    return {
      year: t.year,
      grossEnergy: t.energy,
      netEnergy: net,
      grossPeak: t.peak,
      netPeak: t.peak * (1 - e) * (1 - s),
      efficiencyEnergy: t.energy - afterEff,
      savingEnergy: afterEff - net,
    };
  });
}

/** Net demand in the form that computeGap and autoFill expect. */
export const netTotals = (m: MeasuredTotal[]): DemandTotal[] =>
  m.map((x) => ({ year: x.year, energy: x.netEnergy, peak: x.netPeak }));
