import type { DemandScenario, SupplyScenario } from '../schema';
import { computeDemandSeries, computeSeries, type DemandSeries, type Series } from '../model/series';
import { useDemandStore } from './demandStore';
import { useSupplyStore } from './supplyStore';

// Module-level memo keyed on the identity of the store's objects: every component that calls useSeries shares one
// computation, and a supply change does not recompute the demand. Each cache holds ONE entry, so it assumes one
// caller pair (the active demand and supply scenarios); a caller with other scenarios would evict it on every call.
let demandCache: { demand: DemandScenario; value: DemandSeries } | null = null;
let seriesCache: { d: DemandSeries; supply: SupplyScenario; value: Series } | null = null;

/**
 * The series computed for a pair of scenarios, from the cache while the scenarios have not changed. Exported for
 * tests; the hook below is the caller.
 */
export function seriesFor(demand: DemandScenario, supply: SupplyScenario): Series {
  if (demandCache?.demand !== demand) demandCache = { demand, value: computeDemandSeries(demand) };
  const d = demandCache.value;
  if (seriesCache?.d !== d || seriesCache.supply !== supply) {
    seriesCache = { d, supply, value: computeSeries(d, supply) };
  }
  return seriesCache.value;
}

/**
 * The series computed from the active scenarios (see model/series.ts), recomputed only when a scenario changes.
 * `totals` is the NET demand, after efficiency and saving; the gap and the auto-fill are computed from it.
 * `grossTotals` is the demand before the reductions (the sum of the sectors).
 */
export function useSeries(): Series {
  const demand = useDemandStore((s) => s.scenario);
  const supply = useSupplyStore((s) => s.scenario);
  return seriesFor(demand, supply);
}
