import { useMemo, useRef, type ReactNode } from 'react';
import { he } from '../../i18n/he';
import { supplyCsv } from '../../io/csvExport';
import { FUEL_KEYS, fuelRulesOf, fuelSupplyPoints, isFuelBand, measureNonElectric } from '../../model/carriers';
import { factorsOf } from '../../model/fuel';
import { GAS_DIRECT_KEY } from '../../model/scenarioPlan';
import { computeSupply } from '../../model/supply';
import { toGW } from '../../model/units';
import { useNonElectric, usePlanSupply } from '../../store/usePlanSeries';
import { useCompareStore } from '../../store/compareStore';
import { useDemandStore } from '../../store/demandStore';
import { useSeries } from '../../store/useSeries';
import { useSupplyStore } from '../../store/supplyStore';
import { isPowerUnits, useUiStore } from '../../store/uiStore';
import { ChartCard } from '../charts/ChartCard';
import type { ChartHandle } from '../charts/echartsCore';
import { colorFor, sourceColors } from '../charts/palette';
import { EnergyUnitSelect } from '../charts/EnergyUnitSelect';
import { StackedAreaChart } from '../charts/StackedAreaChart';
import { demandBounds } from './demandBounds';
import { supplyStack } from './supplyGroups';
import { fuelValue, modeNote, supplyValue, unitInfo, useUnitFactor } from './unitSeries';

interface Props {
  title: string;
  titleControls: ReactNode;
  controls: ReactNode;
}

/**
 * The supply chart in the free mode: every source delivers what its curve gives, stacked by source (or by final energy)
 * against the net-demand line; the gap stays white.
 */
export function SupplyChartFree({ title, titleControls, controls }: Props) {
  const scenario = useSupplyStore((s) => s.scenario);
  const targetYear = useUiStore((s) => s.targetYear);
  const units = useUiStore((s) => s.units);
  const energyUnit = useUiStore((s) => s.energyUnit);
  const supplyView = useUiStore((s) => s.supplyView);
  const { years, supplyPoints, gap } = useSeries();
  const compareScenario = useCompareStore((s) => s.supply);
  const chartRef = useRef<ChartHandle>(null);
  const t = he.plan;
  const gw = isPowerUnits(units);
  const { unit, digits } = unitInfo(units, energyUnit);
  const factors = useMemo(() => factorsOf(scenario.sources), [scenario.sources]);
  const valueOf = useMemo(() => supplyValue(units, factors, energyUnit), [units, factors, energyUnit]);
  const demand = useDemandStore((s) => s.scenario);
  const fuelRules = useMemo(() => fuelRulesOf(scenario.sources), [scenario.sources]);
  const nePoints = useNonElectric();
  const storedPlan = usePlanSupply();
  // In toe and emissions modes: the non-electric demand (shown in the demand chart) is supplied by the clean-fuel, hydrogen
  // and fossil imports (fuels, by the fuel mix) and by natural gas (direct gas, a band of its own as in the limited mode).
  const nonElecFuel = useMemo(() => {
    const byKey = new Map<string, number[]>();
    // Like the limited mode: TWh and GW show electricity only; fuels and direct gas go in the other modes (BCM: the gas).
    if (units === 'twh' || isPowerUnits(units)) return byKey;
    const m = measureNonElectric(demand, nePoints, years);
    const pts = fuelSupplyPoints(
      m.fuels.map((f) => ({ year: f.year, energy: f.netEnergy })),
      fuelRules,
    );
    for (const key of FUEL_KEYS) {
      byKey.set(
        key,
        pts.filter((p) => p.source === key).map((p) => fuelValue(units, key, p.energy, energyUnit)),
      );
    }
    byKey.set(GAS_DIRECT_KEY, m.gas.map((g) => fuelValue(units, GAS_DIRECT_KEY, g.netEnergy, energyUnit)));
    return byKey;
  }, [units, demand, nePoints, years, fuelRules, energyUnit]);
  // The demand line (J) is converted to the display unit by each year's supply mix.
  const factor = useUnitFactor(units, supplyPoints, years, factors, energyUnit);

  // ── Chart series: supply categories (or, in the final-energy view, carriers), each one band or, expanded, its items ──
  const expanded = useUiStore((st) => st.expanded);
  const expandedSet = useMemo(() => new Set(expanded), [expanded]);
  const stacked = useMemo(() => {
    const power = (s: (typeof scenario.sources)[number]) =>
      supplyPoints.filter((p) => p.source === s.key).map((p) => (s.enabled ? valueOf(p) : 0));
    // A source that is also a fuel band (fossil import…) is named "(electricity)" here, like in the limited mode.
    const nameOf = (s: (typeof scenario.sources)[number]) =>
      isFuelBand(s.key) ? he.scenarioPlan.powerLabel(s.label) : s.label;
    const fuelBand = (key: string) => ({ key, name: he.scenarioPlan.sources[key] ?? key, values: nonElecFuel.get(key) ?? [] });
    const fuels = FUEL_KEYS.map(fuelBand);
    const gas = [fuelBand(GAS_DIRECT_KEY)];
    // In BCM mode only gas sources go into the electricity stack.
    const bands = scenario.sources
      .filter((s) => s.enabled && (units !== 'bcm' || factors(s.key).burnsGas))
      .map((s) => ({
        key: s.key,
        name: nameOf(s),
        color: colorFor(sourceColors, s.key, scenario.sources.indexOf(s)),
        values: power(s),
      }));
    return supplyStack(supplyView, bands, fuels, gas, he.scenarioPlan.sources[GAS_DIRECT_KEY]!, expandedSet);
  }, [scenario, supplyPoints, valueOf, units, nonElecFuel, factors, supplyView, expandedSet]);
  // The gap isn't colored: it stays white, between the top of the stack and the demand line.
  // Demand per carrier, cumulative: electricity, electricity + fuels, and total (+ direct gas), as in the limited mode.
  const fuelsShown = nonElecFuel.size > 0;
  const demandLines = useMemo(() => {
    const elec = gap.map((g) => (gw ? toGW(g.peakDemand) : g.demandEnergy * factor(g.year)));
    const sum = (keys: readonly string[]) =>
      gap.map((_, i) => keys.reduce((a, key) => a + (nonElecFuel.get(key)?.[i] ?? 0), 0));
    const fuels = sum(FUEL_KEYS);
    const gas = sum([GAS_DIRECT_KEY]);
    const withFuels = elec.map((v, i) => v + fuels[i]!);
    return { elec, withFuels, total: withFuels.map((v, i) => v + gas[i]!) };
  }, [gap, gw, factor, nonElecFuel]);
  const line = useMemo(
    () =>
      fuelsShown
        ? { name: he.scenarioPlan.totalDemand, values: demandLines.total, tag: he.scenarioPlan.tags.total }
        : { name: t.netDemand, values: demandLines.elec },
    [fuelsShown, demandLines, t],
  );
  // Dashed bounds: the electricity demand and electricity + fuels (only where fuels are shown: shaped like the limited mode).
  const bounds = useMemo(() => (fuelsShown ? demandBounds(demandLines) : undefined), [fuelsShown, demandLines]);
  // The comparison scenario: its total supply each year, in the selected unit.
  const compare = useMemo(() => {
    if (!compareScenario) return undefined;
    const total = new Map<number, number>();
    for (const p of computeSupply(compareScenario, years)) total.set(p.year, (total.get(p.year) ?? 0) + valueOf(p));
    return [{ name: he.compare.line(compareScenario.name), values: years.map((y) => total.get(y) ?? 0) }];
  }, [compareScenario, years, valueOf]);

  const note = [modeNote(units, 'supply'), nonElecFuel.size > 0 ? t.fuelsSuppliedNote : ''].filter(Boolean).join(' ');

  return (
      <ChartCard
        title={title}
        titleControls={titleControls}
        fileStem={`${scenario.name}-supply`}
        csv={() =>
          supplyCsv(gap, supplyPoints, scenario.sources, {
            points: storedPlan.fuels,
            label: (key) => he.scenarioPlan.sources[key] ?? key,
          })
        }
        toPng={() => chartRef.current?.toPng() ?? null}
        compareName={compareScenario?.name}
        controls={controls}
        wideControls
        footer={`${t.gapWhite} ${note ? `${note} ` : ''}${he.sampleData}`}
      >
        <StackedAreaChart
          ref={chartRef}
          years={years}
          stacked={stacked}
          line={line}
          lineSolid
          bounds={bounds}
          compare={compare}
          unit={unit}
          unitMenu={units === 'toe' ? <EnergyUnitSelect /> : undefined}
          digits={digits}
          targetYear={targetYear}
          height={370}
        />
      </ChartCard>
  );
}
