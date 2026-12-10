import { HISTORY_UNTIL } from '../data/history';
import { measureNonElectric, projectNonElectric, type NonElectricPoint } from '../model/carriers';
import { computeGap, type GapPoint } from '../model/gap';
import { fillGas, planSupply, type GasShortfall, type PlanSupply } from '../model/scenarioPlan';
import type { DemandSeries } from '../model/series';
import type { SupplyPoint } from '../model/supply';
import type { DemandScenario, SupplyScenario } from '../schema';
import { useDemandStore } from './demandStore';
import { useSupplyStore } from './supplyStore';
import { useUiStore } from './uiStore';
import { useSeries } from './useSeries';

// Module-level memos (like useSeries): every component shares one computation. Each holds ONE entry, so each assumes
// one caller pair (the active demand and supply scenarios); the key includes `demand` because the non-electric demand
// reads it directly, not only through `totals`.
let neCache: { points: DemandSeries['demandPoints']; value: NonElectricPoint[] } | null = null;
let planCache: { demand: DemandScenario; totals: DemandSeries['totals']; supply: SupplyScenario; value: PlanSupply } | null = null;
let limitedCache: { demand: DemandScenario; totals: DemandSeries['totals']; supply: SupplyScenario; value: LimitedSupply } | null = null;

/** The non-electric demand by sector and year (gross), from the cache while the electricity demand is unchanged. */
function nonElectricFor(demand: DemandScenario, series: DemandSeries): NonElectricPoint[] {
  if (neCache?.points !== series.demandPoints) neCache = { points: series.demandPoints, value: projectNonElectric(demand, series.demandPoints) };
  return neCache.value;
}

/** The non-electric demand (fuels and direct gas) by sector and year, before efficiency and saving. */
export function useNonElectric(): NonElectricPoint[] {
  const demand = useDemandStore((s) => s.scenario);
  return nonElectricFor(demand, useSeries());
}

/**
 * The supply of the plan tab, from the shared supply scenario: the electricity sources (cut at the net electricity
 * demand), and the fuels and direct gas by the net non-electric demand. Recomputed only when the demand or supply changes;
 * with `enabled` false (the limited mode shows its own supply) it computes nothing and returns null.
 */
export function usePlanSupply(enabled?: true): PlanSupply;
export function usePlanSupply(enabled: boolean): PlanSupply | null;
export function usePlanSupply(enabled = true): PlanSupply | null {
  const demand = useDemandStore((s) => s.scenario);
  const supply = useSupplyStore((s) => s.scenario);
  const series = useSeries();
  if (!enabled) return null;
  if (planCache?.demand !== demand || planCache.totals !== series.totals || planCache.supply !== supply) {
    const m = measureNonElectric(demand, nonElectricFor(demand, series), series.years);
    const fuels = series.years.map((year, i) => ({ year, fuels: m.fuels[i]!.netEnergy, gas: m.gas[i]!.netEnergy }));
    planCache = {
      demand,
      totals: series.totals,
      supply,
      value: planSupply(supply, series.years, series.totals, fuels),
    };
  }
  return planCache.value;
}

/** The supply limited to the demand: the scenario with its gas computed on the fly, the stack, and what the build rate leaves out. */
export interface LimitedSupply {
  /** The scenario with the gas curve refilled within the gas build rate (not stored). */
  scenario: SupplyScenario;
  /** The years the gas build rate leaves the demand uncovered, and by how much gas. */
  shortfall: GasShortfall[];
  /** The stack: every carrier cut at its demand. */
  plan: PlanSupply;
  /** Energy and peak coverage of the electricity stack against the net demand. */
  gap: GapPoint[];
}

/**
 * The demand-limited supply of the active scenarios, or null when `enabled` is false (the free mode needs none of it).
 * The gas is computed here and not written to the scenario, so switching the mode never edits anything. Module-level memo.
 */
export function useLimitedSupply(enabled: true): LimitedSupply;
export function useLimitedSupply(enabled: boolean): LimitedSupply | null;
export function useLimitedSupply(enabled: boolean): LimitedSupply | null {
  const demand = useDemandStore((s) => s.scenario);
  const supply = useSupplyStore((s) => s.scenario);
  const series = useSeries();
  if (!enabled) return null;
  if (limitedCache?.demand !== demand || limitedCache.totals !== series.totals || limitedCache.supply !== supply) {
    const m = measureNonElectric(demand, nonElectricFor(demand, series), series.years);
    const fuels = series.years.map((year, i) => ({ year, fuels: m.fuels[i]!.netEnergy, gas: m.gas[i]!.netEnergy }));
    const filled = fillGas(supply, series.totals, { historyUntil: HISTORY_UNTIL });
    const plan = planSupply(filled.scenario, series.years, series.totals, fuels);
    limitedCache = {
      demand,
      totals: series.totals,
      supply,
      value: {
        scenario: filled.scenario,
        shortfall: filled.shortfall,
        plan,
        gap: computeGap(series.totals, plan.electric, filled.scenario),
      },
    };
  }
  return limitedCache.value;
}

/** What the supply chart, the KPI cards and the panels show: the stored supply (free) or the demand-limited one. */
export interface ModeSupply {
  limited: boolean;
  /** The scenario whose curves are shown (limited: with the gas computed). */
  scenario: SupplyScenario;
  /** The electricity sources' installed power and delivered energy per year. */
  points: SupplyPoint[];
  gap: GapPoint[];
  /** Fuels, direct gas and the electric stack by carrier (planSupply). */
  plan: PlanSupply;
  /** Limited mode only: the years the gas build rate leaves the demand uncovered. */
  shortfall: GasShortfall[];
}

/** The supply as the toggle in the supply chart card says (`uiStore.supplyLimit`). */
export function useModeSupply(): ModeSupply {
  const limited = useUiStore((s) => s.supplyLimit === 'limited');
  const supply = useSupplyStore((s) => s.scenario);
  const series = useSeries();
  const stored = usePlanSupply(!limited);
  const lim = useLimitedSupply(limited);
  if (lim) return { limited: true, scenario: lim.scenario, points: lim.plan.electric, gap: lim.gap, plan: lim.plan, shortfall: lim.shortfall };
  if (!stored) throw new Error('useModeSupply: the free mode computes the stored plan');
  return { limited: false, scenario: supply, points: series.supplyPoints, gap: series.gap, plan: stored, shortfall: [] };
}
