/**
 * תוצאות הייחוס של המנוע לצירוף אחד של תרחיש ביקוש ומדיניות היצע: הקלט והפלט של כל פונקציה מרכזית.
 * מנוע ה-Python משחזר אותן (backend/tests/test_goldens.py). לא בשימוש בממשק.
 */
import { demandPresets, supplyPresets } from '../data/baseline';
import { catalog } from '../data/catalog';
import { defaultLcoeSystem, sourceOutputs } from '../data/lcoeSystem';
import { planParamsOf } from '../data/scenarioPlan';
import { defaultMaxPower, defaultWeights, scoreFor, trilemmaScores } from '../data/trilemma';
import type { DemandPreset, SupplyPreset, SupplyScenario } from '../schema';
import { autoAdjust } from './autofill';
import { measureNonElectric, projectNonElectric } from './carriers';
import { projectSubSectors } from './demand';
import { flatCarbon, lcoeTable, type CarbonPath } from './lcoe';
import { computeLandUse } from './landUse';
import { factorsOf, fuelRatios } from './fuel';
import { capsOf, idealSupply, mixMetrics, startRangesOf } from './priority';
import { planSupply } from './scenarioPlan';
import { computeDemandSeries, computeSeries } from './series';

/** התיקייה של קובצי הייחוס. */
export const GOLDEN_DIR = 'backend/tests/goldens';

/** הגדרות כלי התעדוף בקובצי הייחוס (ברירות המחדל של priorityStore). */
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

/** תרחיש היצע שכל נקודות ההספק שלו מוכפלות ב-k. */
const scaled = (s: SupplyScenario, k: number): SupplyScenario => ({
  ...s,
  sources: s.sources.map((x) => ({ ...x, capacity: x.capacity.map((c) => ({ year: c.year, power: c.power * k })) })),
});

/** הקלט והפלט של צירוף אחד. */
export function goldenFor(d: DemandPreset, p: SupplyPreset) {
  const demand = demandPresets[d];
  const supply = supplyPresets[d][p];
  const ds = computeDemandSeries(demand);
  const series = computeSeries(ds, supply);
  const ne = projectNonElectric(demand, ds.demandPoints);
  const m = measureNonElectric(demand, ne, ds.years);
  const fuels = ds.years.map((year, i) => ({ year, fuels: m.fuels[i].netEnergy, gas: m.gas[i].netEnergy }));
  const plan = planSupply(supply, planParamsOf(supply), ds.years, ds.totals, fuels, demand.horizonYear);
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
    // התאמה לא טריוויאלית: היצע מוקטן (השלמה) ומוגדל (הקטנה יחסית).
    autoAdjustDeficit: autoAdjust(ds.totals, scaled(supply, 0.6)),
    autoAdjustSurplus: autoAdjust(ds.totals, scaled(supply, 1.5)),
    ideal,
    mix: mixMetrics(computeSeries(ds, ideal.scenario).supplyPoints, scoreFor, factorsOf(supply.sources)),
  };
}
