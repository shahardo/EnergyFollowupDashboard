/**
 * The engine's reference results for one pair of demand scenario and supply policy: the input and output of every main function.
 * The Python engine reproduces them (backend/tests/test_goldens.py). Not used in the UI.
 */
import { demandPresets, supplyPresets } from '../data/baseline';
import { catalog } from '../data/catalog';
import { defaultLcoeSystem, sourceOutputs } from '../data/lcoeSystem';
import { defaultMaxPower, defaultWeights, scoreFor, trilemmaScores } from '../data/trilemma';
import type { DemandPreset, SupplyPreset, SupplyScenario } from '../schema';
import { autoAdjust } from '../model/autofill';
import { measureNonElectric, projectNonElectric } from '../model/carriers';
import { projectSubSectors } from '../model/demand';
import { flatCarbon, lcoeTable, type CarbonPath } from '../model/lcoe';
import { computeLandUse } from '../model/landUse';
import { factorsOf, fuelRatios } from '../model/fuel';
import { capsOf, idealSupply, mixMetrics, startRangesOf } from '../model/priority';
import { planSupply } from '../model/scenarioPlan';
import { computeDemandSeries, computeSeries } from '../model/series';

/** The folder of the reference files. */
export const GOLDEN_DIR = 'backend/tests/goldens';

/** The priority tool settings in the reference files (priorityStore's defaults). */
const PRIORITY = { minFeasibility: 0.2, retireBelow: 5, retireByYear: 2040 };

/** The carbon price paths the LCOE goldens cover ($/kg): none, $50/t flat, and $25/t in 2030 rising to $150/t in 2050. */
const lcoePaths = (baseYear: number): Record<string, CarbonPath> => ({
  none: flatCarbon(0, baseYear),
  flat50: flatCarbon(0.05, baseYear),
  rising: {
    points: [
      { year: 2030, price: 0.025 },
      { year: 2050, price: 0.15 },
    ],
  },
});

/** A supply scenario with all its power points multiplied by k. */
const scaled = (s: SupplyScenario, k: number): SupplyScenario => ({
  ...s,
  sources: s.sources.map((x) => ({ ...x, capacity: x.capacity.map((c) => ({ year: c.year, power: c.power * k })) })),
});

/** The input and output of one pair. */
export function goldenFor(d: DemandPreset, p: SupplyPreset) {
  const demand = demandPresets[d];
  const supply = supplyPresets[d][p];
  const ds = computeDemandSeries(demand);
  const series = computeSeries(ds, supply);
  const ne = projectNonElectric(demand, ds.demandPoints);
  const m = measureNonElectric(demand, ne, ds.years);
  const fuels = ds.years.map((year, i) => ({ year, fuels: m.fuels[i]!.netEnergy, gas: m.gas[i]!.netEnergy }));
  const plan = planSupply(supply, ds.years, ds.totals, fuels);
  const base = demand.baseYear;
  const system = defaultLcoeSystem(base);
  const outputs = sourceOutputs(catalog.sources);
  const paths = lcoePaths(base);
  const lcoe = Object.fromEntries(
    Object.entries(paths).map(([k, carbonPrice]) => [k, lcoeTable(supply, { ...system, carbonPrice }, base, outputs)]),
  );
  const scores = Object.fromEntries(supply.sources.map((s) => [s.key, scoreFor(s.key)]));
  const opts = {
    weights: defaultWeights,
    ...PRIORITY,
    maxPower: capsOf(supply, defaultMaxPower),
    startYears: startRangesOf(supply),
  };
  const ideal = idealSupply(ds.totals, supply, scoreFor, opts);
  return {
    input: { demand, supply, lcoe: { baseYear: base, system, outputs, paths }, scores: { ...scores, other: trilemmaScores.other }, priority: opts },
    series,
    subSectors: projectSubSectors(demand),
    nonElectric: ne,
    nonElectricMeasured: m,
    plan,
    landUse: computeLandUse(supply, ds.years),
    lcoe,
    fuelRatios: fuelRatios(series.supplyPoints, ds.years, factorsOf(supply.sources)),
    autoAdjust: autoAdjust(ds.totals, supply),
    // A non-trivial adjustment: a scaled-down supply (fill) and a scaled-up one (relative reduction).
    autoAdjustDeficit: autoAdjust(ds.totals, scaled(supply, 0.6)),
    autoAdjustSurplus: autoAdjust(ds.totals, scaled(supply, 1.5)),
    ideal,
    mix: mixMetrics(computeSeries(ds, ideal.scenario).supplyPoints, scoreFor, factorsOf(supply.sources)),
  };
}
