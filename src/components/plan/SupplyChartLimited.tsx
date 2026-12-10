import { useMemo, useRef, type ReactNode } from 'react';
import { he } from '../../i18n/he';
import { planSupplyCsv } from '../../io/csvExport';
import { FUEL_KEYS, isFuelBand } from '../../model/carriers';
import { factorsOf } from '../../model/fuel';
import { GAS_DIRECT_KEY } from '../../model/scenarioPlan';
import { computeSupply } from '../../model/supply';
import { toGW } from '../../model/units';
import { useCompareStore } from '../../store/compareStore';
import { useSupplyStore } from '../../store/supplyStore';
import { useLimitedSupply } from '../../store/usePlanSeries';
import { useSeries } from '../../store/useSeries';
import { isPowerUnits, useUiStore } from '../../store/uiStore';
import { ChartCard } from '../charts/ChartCard';
import type { ChartHandle } from '../charts/echartsCore';
import { carrierColors, colorFor, sourceColors } from '../charts/palette';
import { EnergyUnitSelect } from '../charts/EnergyUnitSelect';
import { StackedAreaChart } from '../charts/StackedAreaChart';
import { supplyStack } from './supplyGroups';
import { fuelValue, modeNote, supplyValue, unitInfo, useUnitFactor } from './unitSeries';

/** The fuel (non-electricity) bands of the supply chart. */
const isNonElectricKey = (key: string) => isFuelBand(key) || key === GAS_DIRECT_KEY;

interface Props {
  title: string;
  titleControls: ReactNode;
  controls: ReactNode;
}

/**
 * The supply chart in the demand-limited mode: every carrier is cut at its demand (electricity, then fuels, then direct
 * gas), the surplus is cut from the top, and the gas (and the fossil import) fill the rest. In the energy-source view,
 * dashed bound lines mark each carrier's demand. The gas is computed on the fly within its build rate (`useLimitedSupply`).
 */
export function SupplyChartLimited({ title, titleControls, controls }: Props) {
  const scenario = useSupplyStore((s) => s.scenario);
  const targetYear = useUiStore((s) => s.targetYear);
  const units = useUiStore((s) => s.units);
  const energyUnit = useUiStore((s) => s.energyUnit);
  const supplyView = useUiStore((s) => s.supplyView);
  const expanded = useUiStore((s) => s.expanded);
  const compareScenario = useCompareStore((s) => s.supply);
  const { years, totals } = useSeries();
  const plan = useLimitedSupply(true).plan;
  const chartRef = useRef<ChartHandle>(null);
  const t = he.scenarioPlan;
  const gw = isPowerUnits(units);
  // TWh/y, GW and GWeff show electricity only; fuels and direct gas go in the toe, BCM and emissions modes.
  const noFuels = units === 'twh' || gw;
  const { unit, digits } = unitInfo(units, energyUnit);
  const factors = useMemo(() => factorsOf(scenario.sources), [scenario.sources]);
  const valueOf = useMemo(() => supplyValue(units, factors, energyUnit), [units, factors, energyUnit]);
  const factor = useUnitFactor(units, plan.electric, years, factors, energyUnit);
  const expandedSet = useMemo(() => new Set(expanded), [expanded]);

  /** The name of a source (from the scenario; a source that's also a fuel band gets "(electricity)") or of a fuel. */
  const label = useMemo(() => {
    const fuelLabel = (key: string) => t.sources[key] ?? key;
    const sourceLabel = (key: string) => {
      const src = scenario.sources.find((x) => x.key === key)?.label ?? t.sources[key] ?? key;
      return isFuelBand(key) ? t.powerLabel(src) : src;
    };
    return (key: string) => (isNonElectricKey(key) ? fuelLabel(key) : sourceLabel(key));
  }, [scenario.sources, t]);

  const stacked = useMemo(() => {
    const electric = plan.electricKeys.map((key, i) => ({
      key,
      name: label(key),
      color: colorFor(sourceColors, key, i),
      values: plan.electric.filter((p) => p.source === key).map(valueOf),
    }));
    const fuelBand = (key: string) => ({
      key,
      name: label(key),
      values: noFuels
        ? years.map(() => 0)
        : plan.fuels.filter((p) => p.source === key).map((p) => fuelValue(units, key, p.energy, energyUnit)),
    });
    const fuels = FUEL_KEYS.map(fuelBand);
    const gas = [fuelBand(GAS_DIRECT_KEY)];
    return supplyStack(supplyView, electric, fuels, gas, label(GAS_DIRECT_KEY), expandedSet);
  }, [plan, units, energyUnit, label, valueOf, supplyView, years, noFuels, expandedSet]);

  // Demand per carrier, cumulative: electricity, electricity + fuels, and total. Fuels are fully supplied, so their demand = their supply.
  const demandLines = useMemo(() => {
    const elec = totals.map((d) => (gw ? toGW(d.peak) : d.energy * factor(d.year)));
    if (noFuels) return { elec, withFuels: elec, total: elec };
    const sum = (keys: string[]) => {
      const out = years.map(() => 0);
      for (const p of plan.fuels) {
        if (keys.includes(p.source)) out[years.indexOf(p.year)]! += fuelValue(units, p.source, p.energy, energyUnit);
      }
      return out;
    };
    const fuels = sum([...FUEL_KEYS]);
    const gas = sum([GAS_DIRECT_KEY]);
    const withFuels = elec.map((v, i) => v + fuels[i]!);
    return { elec, withFuels, total: withFuels.map((v, i) => v + gas[i]!) };
  }, [totals, plan, years, units, energyUnit, gw, noFuels, factor]);

  // Clear bounds per carrier: electricity, and above it electricity + fuels; the total line is also the gas bound (direct
  // gas is the top band), so gas has no line of its own. A line that coincides with the one below it isn't drawn.
  // In the power units the only line is the electricity demand, labelled as such.
  const carriersShown = !noFuels;
  const line = useMemo(
    () =>
      noFuels
        ? { name: t.electricDemand, values: demandLines.elec, tag: t.tags.electric }
        : { name: t.totalDemand, values: demandLines.total, tag: t.tags.total },
    [demandLines, t, noFuels],
  );
  const bounds = useMemo(() => {
    if (!carriersShown) return undefined;
    const same = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]!) < 1e-6);
    const out = [{ name: t.electricDemand, values: demandLines.elec, color: carrierColors.electricity, tag: t.tags.electric }];
    if (!same(demandLines.withFuels, demandLines.elec) && !same(demandLines.withFuels, demandLines.total)) {
      out.push({ name: t.electricFuelDemand, values: demandLines.withFuels, color: carrierColors.fuels, tag: t.tags.fuels });
    }
    return out;
  }, [carriersShown, demandLines, t]);

  // The comparison scenario: its total supply each year (as it stores it), in the selected unit.
  const compare = useMemo(() => {
    if (!compareScenario) return undefined;
    const total = new Map<number, number>();
    for (const p of computeSupply(compareScenario, years)) total.set(p.year, (total.get(p.year) ?? 0) + valueOf(p));
    return [{ name: he.compare.line(compareScenario.name), values: years.map((y) => total.get(y) ?? 0) }];
  }, [compareScenario, years, valueOf]);

  const note = [modeNote(units, 'supply'), noFuels ? t.elecOnlyNote : ''].filter(Boolean).join(' ');

  return (
    <ChartCard
      title={title}
      titleControls={titleControls}
      fileStem={`${scenario.name}-supply-limited`}
      csv={() => planSupplyCsv(years, plan.electric, plan.fuels, label)}
      toPng={() => chartRef.current?.toPng() ?? null}
      compareName={compareScenario?.name}
      controls={controls}
      wideControls
      footer={`${he.supplyLimit.limitedHint} ${note ? `${note} ` : ''}${he.sampleData}`}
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
