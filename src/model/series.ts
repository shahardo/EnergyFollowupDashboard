import type { DemandScenario, SupplyScenario } from '../schema';
import { demandTotals, projectDemand, type DemandPoint, type DemandTotal } from './demand';
import { computeGap, type GapPoint } from './gap';
import { applyMeasures, netTotals, type MeasuredTotal } from './measures';
import { computeSupply, type SupplyPoint } from './supply';
import { yearRange } from './years';

/** The demand side of the calculation chain. */
export interface DemandSeries {
  years: number[];
  demandPoints: DemandPoint[];
  /** The demand before the reductions (the sum of the sectors). */
  grossTotals: DemandTotal[];
  /** The demand before and after the reductions, and the breakdown of the reduction. */
  measured: MeasuredTotal[];
  /** The **net** demand, after efficiency and saving; the gap and the auto-fill are computed from it. */
  totals: DemandTotal[];
}

/** All the series computed from a demand scenario and a supply scenario. */
export interface Series extends DemandSeries {
  supplyPoints: SupplyPoint[];
  gap: GapPoint[];
}

/** Demand by sector → gross total → reductions → net demand. */
export function computeDemandSeries(demand: DemandScenario): DemandSeries {
  const years = yearRange(demand.baseYear, demand.horizonYear);
  const demandPoints = projectDemand(demand);
  const grossTotals = demandTotals(demandPoints);
  const measured = applyMeasures(grossTotals, demand.measures, demand.baseYear, demand.horizonYear);
  return { years, demandPoints, grossTotals, measured, totals: netTotals(measured) };
}

/** Adds the supply side and the gap to demand series that were already computed. */
export function computeSeries(d: DemandSeries, supply: SupplyScenario): Series {
  const supplyPoints = computeSupply(supply, d.years);
  return { ...d, supplyPoints, gap: computeGap(d.totals, supplyPoints, supply) };
}
