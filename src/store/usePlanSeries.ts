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

// מטמונים ברמת המודול (כמו useSeries): כל הרכיבים משתפים חישוב אחד.
let neCache: { points: DemandSeries['demandPoints']; value: NonElectricPoint[] } | null = null;
let planCache: { totals: DemandSeries['totals']; supply: SupplyScenario; value: PlanSupply } | null = null;
let limitedCache: { totals: DemandSeries['totals']; supply: SupplyScenario; value: LimitedSupply } | null = null;

/** הביקוש שאינו חשמל לפי מגזר ושנה (ברוטו), מהמטמון כשהביקוש לחשמל לא השתנה. */
function nonElectricFor(demand: DemandScenario, series: DemandSeries): NonElectricPoint[] {
  if (neCache?.points !== series.demandPoints) neCache = { points: series.demandPoints, value: projectNonElectric(demand, series.demandPoints) };
  return neCache.value;
}

/** הביקוש שאינו חשמל (דלקים וגז ישיר) לפי מגזר ושנה, לפני התייעלות וחיסכון. */
export function useNonElectric(): NonElectricPoint[] {
  const demand = useDemandStore((s) => s.scenario);
  return nonElectricFor(demand, useSeries());
}

/**
 * האספקה של טאב תכנון התרחישים, מתרחיש ההיצע המשותף: מקורות החשמל (מקוצצים בביקוש נטו לחשמל),
 * והדלקים והגז הישיר לפי הביקוש שאינו חשמל (נטו). מחושב מחדש רק כשהביקוש או ההיצע משתנים.
 */
export function usePlanSupply(): PlanSupply {
  const demand = useDemandStore((s) => s.scenario);
  const supply = useSupplyStore((s) => s.scenario);
  const series = useSeries();
  if (planCache?.totals !== series.totals || planCache.supply !== supply) {
    const m = measureNonElectric(demand, nonElectricFor(demand, series), series.years);
    const fuels = series.years.map((year, i) => ({ year, fuels: m.fuels[i].netEnergy, gas: m.gas[i].netEnergy }));
    planCache = {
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
  if (limitedCache?.totals !== series.totals || limitedCache.supply !== supply) {
    const m = measureNonElectric(demand, nonElectricFor(demand, series), series.years);
    const fuels = series.years.map((year, i) => ({ year, fuels: m.fuels[i].netEnergy, gas: m.gas[i].netEnergy }));
    const filled = fillGas(supply, series.totals, { historyUntil: HISTORY_UNTIL });
    const plan = planSupply(filled.scenario, series.years, series.totals, fuels);
    limitedCache = {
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
  const stored = usePlanSupply();
  const lim = useLimitedSupply(limited);
  if (lim) return { limited: true, scenario: lim.scenario, points: lim.plan.electric, gap: lim.gap, plan: lim.plan, shortfall: lim.shortfall };
  return { limited: false, scenario: supply, points: series.supplyPoints, gap: series.gap, plan: stored, shortfall: [] };
}
