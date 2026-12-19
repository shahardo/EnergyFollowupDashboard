import { useCallback, useMemo } from 'react';
import type { RunResult } from '../../api/client';
import { CDR_KEY, FINAL_USE_KEY } from '../../api/schemas';
import { useGroupBands } from '../../components/charts/GroupToggles';
import { carrierColors, CDR_COLOR, colorFor, FINAL_USE_COLOR, NEUTRAL_GRAY, sourceColors } from '../../components/charts/palette';
import { sourceCategoryGroups } from '../../components/plan/supplyGroups';
import { energyFactor, energyUnitInfo } from '../../components/plan/unitSeries';
import { sectorOfCommodity, topSectorOf } from '../../data/catalog';
import { he } from '../../i18n/he';
import { measureNonElectric } from '../../model/carriers';
import { factorsOf, fuelCo2, sourceCo2 } from '../../model/fuel';
import { groupTotal, type SeriesGroup } from '../../model/groups';
import { computeSupply } from '../../model/supply';
import { toGW, toMt, toTWh } from '../../model/units';
import { useDemandStore } from '../../store/demandStore';
import { useNonElectric, usePlanSupply } from '../../store/usePlanSeries';
import { useSeries } from '../../store/useSeries';
import { useSupplyStore } from '../../store/supplyStore';
import { useUiStore } from '../../store/uiStore';

/** Whether an emissions key is a final-use one (`_finalUse`, or `_finalUse:<fuel>` from the blends / direct gas). */
const isFinalUse = (key: string) => key === FINAL_USE_KEY || key.startsWith(`${FINAL_USE_KEY}:`);
/** The name of a final-use band: its fuel (oil products, clean fuels, hydrogen, direct gas), else the group's name. */
const finalUseName = (key: string) => he.optimize.emissionsFuels[key.slice(FINAL_USE_KEY.length + 1)] ?? he.optimize.emissionsFinalUse;

/**
 * Everything the optimisation tab's charts draw from a run's result: the dashboard's years, the model's series per source /
 * carrier (capacity, generation, final energy, emissions), the grouped versions under the shared expand state, and the
 * active scenario's own lines to compare with. Memoised on the result and the scenarios, as the page's inline memos were.
 */
export function useOsemosysSeries(result: RunResult | null) {
  const demand = useDemandStore((s) => s.scenario);
  const supply = useSupplyStore((s) => s.scenario);
  const energyUnit = useUiStore((s) => s.energyUnit);
  const plan = usePlanSupply();
  const { totals, years: demandYears } = useSeries();
  const nonElectric = useNonElectric();
  const t = he.optimize;
  // ── The charts: dashboard years only, sources in the scenario's order, and the active scenario against them ──
  const years = useMemo(
    () => (result ? result.years.filter((y) => y >= demand.baseYear && y <= demand.horizonYear) : []),
    [result, demand.baseYear, demand.horizonYear],
  );
  const labels = useMemo(() => new Map(supply.sources.map((s) => [s.key, s.label])), [supply.sources]);
  const order = useMemo(() => supply.sources.map((s) => s.key), [supply.sources]);
  const series = useCallback(
    <T extends { year: number; source: string }>(rows: T[], value: (r: T) => number) => {
      if (!result) return [];
      const by = new Map(rows.map((r) => [`${r.source}|${r.year}`, value(r)]));
      return order
        .map((key, i) => ({
          key,
          name: labels.get(key) ?? key,
          color: colorFor(sourceColors, key, i),
          values: years.map((y) => by.get(`${key}|${y}`) ?? 0),
        }))
        .filter((s) => s.values.some((v) => v > 0.01));
    },
    [result, order, labels, years],
  );
  const capacity = useMemo(
    () => (result ? series(result.capacity, (r: { power: number }) => toGW(r.power)) : []),
    [result, series],
  );
  const production = useMemo(
    () => (result ? series(result.production, (r: { electricity: number }) => toTWh(r.electricity)) : []),
    [result, series],
  );
  const ef = energyFactor(energyUnit);
  const energyInfo = energyUnitInfo(energyUnit);
  const dashboard = useMemo(() => {
    const pts = computeSupply(supply, years);
    const sum = (k: 'power' | 'energy') => years.map((y) => pts.filter((p) => p.year === y).reduce((a, p) => a + p[k], 0));
    return { gw: sum('power').map(toGW), twh: sum('energy').map(toTWh) };
  }, [supply, years]);
  /** The active scenario's net electricity demand (TWh), what the model's generation is compared with. */
  const dashboardElec = useMemo(
    () =>
      years.map((y) => {
        const i = demandYears.indexOf(y);
        return i < 0 ? 0 : toTWh(totals[i]!.energy);
      }),
    [years, demandYears, totals],
  );
  // The carrier mix the model chose (final energy), against the dashboard's final energy
  const endUseGroups = useMemo((): SeriesGroup[] => {
    if (!result?.endUse) return [];
    // Each carrier's items are the main sectors (a split heat sector folds into its parent), as in the demand chart.
    const sectorLabel = new Map(demand.sectors.map((s) => [s.key, s.label]));
    const tops = [...new Set(demand.sectors.map((s) => topSectorOf(s.key)))];
    const sum = new Map<string, number>();
    for (const e of result.endUse) {
      const top = topSectorOf(sectorOfCommodity(e.commodity) ?? e.commodity);
      const k = `${e.carrier}|${top}|${e.year}`;
      sum.set(k, (sum.get(k) ?? 0) + e.energy);
      if (!tops.includes(top)) tops.push(top);
    }
    return (['electricity', 'fuels', 'gas'] as const).map((c) => ({
      key: `dcarrier:${c}`,
      name: he.plan.carriers[c],
      color: carrierColors[c]!,
      children: tops.map((top) => ({
        key: top,
        name: sectorLabel.get(top) ?? top,
        values: years.map((y) => (sum.get(`${c}|${top}|${y}`) ?? 0) * ef),
      })),
    }));
  }, [result, years, ef, demand.sectors]);
  /** The carrier totals (for the CSV, at the detail the chart had before grouping). */
  const endUse = useMemo(
    () =>
      endUseGroups
        .map((g) => ({ name: g.name, color: g.color, values: groupTotal(g, years.length) }))
        .filter((s) => s.values.some((v) => v > 0.01)),
    [endUseGroups, years],
  );
  const dashboardFinal = useMemo(() => {
    const m = measureNonElectric(demand, nonElectric, demandYears);
    return years.map((y) => {
      const i = demandYears.indexOf(y);
      return i < 0 ? 0 : (totals[i]!.energy + m.fuels[i]!.netEnergy + m.gas[i]!.netEnergy) * ef;
    });
  }, [demand, nonElectric, demandYears, totals, years, ef]);
  // Emissions per source (Mt CO₂eq); a run made before emissionsBySource draws its total as one band
  const emissions = useMemo(() => {
    if (!result) return [];
    if (!result.emissionsBySource) {
      const by = new Map(result.emissions.map((e) => [e.year, toMt(e.co2)]));
      return [{ key: 'total', name: t.emissionsTotal, color: NEUTRAL_GRAY, values: years.map((y) => by.get(y) ?? 0) }];
    }
    const by = new Map(result.emissionsBySource.map((e) => [`${e.source}|${e.year}`, toMt(e.co2)]));
    // Final-use keys the server sent (`_finalUse:<fuel>`, or a plain `_finalUse` from an older run), in its order
    const finalKeys = [...new Set(result.emissionsBySource.map((e) => e.source))].filter(isFinalUse);
    // Carbon removal (a run with an emissions target) is a negative band, last
    return [...order, ...finalKeys, CDR_KEY]
      .map((key, i) => ({
        key,
        name: key === CDR_KEY ? t.emissionsCdr : isFinalUse(key) ? finalUseName(key) : (labels.get(key) ?? key),
        color: key === CDR_KEY ? CDR_COLOR : isFinalUse(key) ? FINAL_USE_COLOR : colorFor(sourceColors, key, i),
        values: years.map((y) => by.get(`${key}|${y}`) ?? 0),
      }))
      .filter((s) => s.values.some((v) => Math.abs(v) > 0.005));
  }, [result, years, order, labels, t]);
  // The active scenario's emissions, as the scenario-planning tab counts them: electricity (lifecycle) and fuels
  const dashboardCo2 = useMemo(() => {
    const factors = factorsOf(supply.sources);
    const total = new Map<number, number>();
    const add = (year: number, kg: number) => total.set(year, (total.get(year) ?? 0) + kg);
    for (const p of plan.electric) add(p.year, sourceCo2(factors(p.source), p.energy));
    for (const p of plan.fuels) add(p.year, fuelCo2(p.source, p.energy));
    return years.map((y) => toMt(total.get(y) ?? 0));
  }, [plan, supply.sources, years]);

  // The cap of the run's emissions target, per year (Mt): the base year's emissions up to the history years, then the path
  const emissionsTarget = useMemo(() => {
    const target = result?.emissionTarget;
    if (!target) return null;
    const cap = new Map(target.path.map((p) => [p.year, toMt(p.co2)]));
    return years.map((y) => cap.get(y) ?? toMt(target.baseCo2));
  }, [result, years]);

  // Grouped for display (supply categories / carriers → sectors), under the shared expand state; CSV stays per item.
  const productionGroups = useMemo(() => sourceCategoryGroups(production), [production]);
  const capacityGroups = useMemo(() => sourceCategoryGroups(capacity), [capacity]);
  const emissionsGroups = useMemo(() => {
    const power = emissions.filter((b) => !isFinalUse(b.key) && b.key !== CDR_KEY);
    const removal = emissions.filter((b) => b.key === CDR_KEY).map((b) => ({ key: `cat:${CDR_KEY}`, name: b.name, color: CDR_COLOR, children: [b] }));
    const fuels = emissions.filter((b) => isFinalUse(b.key));
    // The fuels burnt in final use are one group (expandable into oil products / clean fuels / hydrogen / gas)
    const finalUse = fuels.length
      ? [{ key: `cat:${FINAL_USE_KEY}`, name: t.emissionsFinalUse, color: FINAL_USE_COLOR, children: fuels.map(({ key, name, values }) => ({ key, name, values })) }]
      : [];
    return [...sourceCategoryGroups(power), ...finalUse, ...removal];
  }, [emissions, t]);
  const productionBands = useGroupBands(productionGroups);
  const capacityBands = useGroupBands(capacityGroups);
  const emissionsBands = useGroupBands(emissionsGroups);
  const endUseBands = useGroupBands(endUseGroups);

  return {
    years,
    capacity,
    production,
    endUse,
    endUseGroups,
    emissions,
    productionGroups,
    capacityGroups,
    emissionsGroups,
    productionBands,
    capacityBands,
    emissionsBands,
    emissionsTarget,
    endUseBands,
    dashboard,
    dashboardElec,
    dashboardFinal,
    dashboardCo2,
    energyInfo,
  };
}
