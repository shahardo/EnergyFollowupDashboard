import type { CapacityPoint, ScenarioPlanParams, SourceRule, SupplyScenario, SupplySource } from '../schema';
import type { DemandTotal } from './demand';
import { fuelSupplyPoints } from './carriers';
import { POWER_STEP, roundPower, roundUpPower } from './math';
import { FUEL_RULE_KEYS, POWER_RULE_KEYS, ruleCapacity } from './rules';
import { computeSupply, interpolateCapacity, type SupplyPoint } from './supply';
import { SECONDS_PER_YEAR } from './units';
import { yearRange } from './years';

/** The power channels a rule builds, bottom to top in the stack. */
export const PLAN_RULE_KEYS = POWER_RULE_KEYS;
/** A power channel a rule builds. */
export type PlanRuleKey = (typeof PLAN_RULE_KEYS)[number];
/** The channel that fills what the others leave. */
export const GAS_KEY = 'gas';
/** מפתח הגז הטבעי בשימוש ישיר (לא לייצור חשמל). */
export const GAS_DIRECT_KEY = 'gasDirect';

/** Whether a key is a power channel built by a rule (not a fuel mix). */
export const isRuleKey = (key: string): key is PlanRuleKey => (PLAN_RULE_KEYS as readonly string[]).includes(key);

/** Replaces one source's curve (and enables it). */
const withCurve = (s: SupplyScenario, key: string, capacity: CapacityPoint[]): SupplyScenario => ({
  ...s,
  sources: s.sources.map((x) => (x.key === key ? { ...x, capacity, enabled: true } : x)),
});

/** A source's total capacity cap in the scenario (W; Infinity when none). */
const capOf = (s: SupplyScenario, key: string) => s.sources.find((x) => x.key === key)?.maxPower ?? Infinity;

/** Whether a source is a power channel in rule mode (the fuel bands' rules are shares, not capacity). */
const buildsCapacity = (src: SupplySource | undefined): src is SupplySource & { rule: SourceRule } =>
  !!src?.rule && src.rule.mode === 'rule' && !(FUEL_RULE_KEYS as readonly string[]).includes(src.key);

/**
 * The curve a source's rule gives: one point a year from `base` to `horizon`, each the source's existing fleet (its
 * capacity in the base year) plus what the rule has built, rounded to 0.01 GW and capped by `maxPower`.
 */
export function ruleCurveOf(s: SupplyScenario, key: string, base: number, horizon: number): CapacityPoint[] {
  const src = s.sources.find((x) => x.key === key);
  if (!buildsCapacity(src)) return src?.capacity ?? [];
  const fleet = interpolateCapacity(src.capacity, base);
  const cap = capOf(s, key);
  return yearRange(base, horizon).map((year) => ({
    year,
    power: Math.min(roundPower(fleet + ruleCapacity(src.rule, year)), cap),
  }));
}

/** Options of the gas filler. */
export interface GasFillOptions {
  /** The last history year: up to it the gas follows the need freely; the build rate applies after it. */
  historyUntil?: number;
}

/**
 * A year the gas cannot cover, and by how much (W of gas): the build rate leaves the need uncovered, or the gas has no
 * capacity factor (zero) for an energy gap or no capacity credit (zero) for a peak gap, so no capacity of it could close
 * that gap. For the zero cases `power` is the gap in the other term's unit at a reference of 1 (energy gap per
 * year-second, peak gap as is): a lower bound of the gas that would be missing, never an inflated capacity.
 */
export interface GasShortfall {
  year: number;
  power: number;
}

/** The gas filler's result: the scenario with the gas curve written, and the years that fall short. */
export interface GasFill {
  scenario: SupplyScenario;
  shortfall: GasShortfall[];
}

/**
 * The gas fills what every other enabled source leaves, in energy and in peak:
 * `need = max(energy gap / (CF · year), peak gap / credit)`, rounded up to 0.01 GW. A term the gas cannot serve (CF or
 * credit of 0 and a gap in that term) is left out of the need and reported as a shortfall instead of being divided by a
 * tiny floor, which used to give millions of GW.
 * With a `maxBuildRate` on the gas source the curve may not rise faster than that per year after the history years:
 * a backward pass builds early enough for a later need, a forward pass caps each year at the previous one plus the
 * rate (falls are free, as retirements). A year that the cap leaves below its need is a shortfall.
 */
export function fillGas(scenario: SupplyScenario, totals: DemandTotal[], opts: GasFillOptions = {}): GasFill {
  const gas = scenario.sources.find((s) => s.key === GAS_KEY);
  if (!gas || totals.length === 0) return { scenario, shortfall: [] };
  const years = totals.map((t) => t.year);
  const others = computeSupply({ ...scenario, sources: scenario.sources.filter((s) => s.key !== GAS_KEY) }, years);
  const byYear = new Map<number, { energy: number; firm: number }>();
  for (const p of others) {
    const v = byYear.get(p.year) ?? { energy: 0, firm: 0 };
    v.energy += p.energy;
    v.firm += p.firmPower;
    byYear.set(p.year, v);
  }
  /** Per year: the gap (W) of a term the gas cannot serve at all (0 = none). */
  const blocked: number[] = [];
  const need = totals.map((t) => {
    const o = byYear.get(t.year) ?? { energy: 0, firm: 0 };
    const energyGap = Math.max(0, t.energy - o.energy);
    const peakGap = Math.max(0, t.peak - o.firm);
    const canEnergy = gas.capacityFactor > 0;
    const canPeak = gas.capacityCredit > 0;
    blocked.push(roundUpPower(Math.max(canEnergy ? 0 : energyGap / SECONDS_PER_YEAR, canPeak ? 0 : peakGap)));
    return roundUpPower(
      Math.max(
        canEnergy ? energyGap / (gas.capacityFactor * SECONDS_PER_YEAR) : 0,
        canPeak ? peakGap / gas.capacityCredit : 0,
      ),
    );
  });
  const power = [...need];
  const rateShort: GasShortfall[] = [];
  if (gas.maxBuildRate !== undefined) {
    // The rate on the 0.01 GW grid, so rounding never lets a rise exceed it.
    const rate = Math.floor(gas.maxBuildRate / POWER_STEP + 1e-6) * POWER_STEP;
    const locked = Math.max(1, years.filter((y) => y <= (opts.historyUntil ?? -Infinity)).length);
    for (let i = need.length - 2; i >= locked; i--) power[i] = Math.max(need[i], power[i + 1] - rate);
    for (let i = locked; i < need.length; i++) {
      const cap = power[i - 1] + rate;
      if (power[i] > cap) power[i] = cap;
      if (need[i] > power[i]) rateShort.push({ year: years[i], power: need[i] - power[i] });
    }
  }
  // One entry per year: the build-rate gap and the unservable term, whichever is larger.
  const gap = new Map(rateShort.map((x) => [x.year, x.power]));
  years.forEach((year, i) => {
    if (blocked[i] > 0) gap.set(year, Math.max(gap.get(year) ?? 0, blocked[i]));
  });
  const shortfall: GasShortfall[] = years.filter((y) => gap.has(y)).map((year) => ({ year, power: gap.get(year)! }));
  const curve = years.map((year, i) => ({ year, power: power[i] }));
  return { scenario: withCurve(scenario, GAS_KEY, curve), shortfall };
}

/** `fillGas` without the shortfall: the scenario with the gas curve refilled. */
export const refillGas = (scenario: SupplyScenario, totals: DemandTotal[], opts: GasFillOptions = {}): SupplyScenario =>
  fillGas(scenario, totals, opts).scenario;

/** שנות הבסיס והאופק של הביקוש. */
const span = (totals: DemandTotal[]) => ({ base: totals[0].year, horizon: totals[totals.length - 1].year });

/**
 * Applies one power channel's rule to the supply scenario: its curve is rewritten (fleet + rule, up to its `maxPower`)
 * and the gas is refilled. Other sources, also hand-edited ones, are kept. A channel not in rule mode is left as it is.
 */
export function applyRule(
  scenario: SupplyScenario,
  key: string,
  totals: DemandTotal[],
  opts: GasFillOptions = {},
): SupplyScenario {
  if (totals.length === 0 || !buildsCapacity(scenario.sources.find((x) => x.key === key))) return scenario;
  const { base, horizon } = span(totals);
  return refillGas(withCurve(scenario, key, ruleCurveOf(scenario, key, base, horizon)), totals, opts);
}

/** Applies every power channel's rule and then fills with gas (building the ready-made scenarios). */
export function applyRules(scenario: SupplyScenario, totals: DemandTotal[], opts: GasFillOptions = {}): SupplyScenario {
  if (totals.length === 0) return scenario;
  const { base, horizon } = span(totals);
  let s = scenario;
  for (const src of scenario.sources) {
    if (buildsCapacity(src)) s = withCurve(s, src.key, ruleCurveOf(scenario, src.key, base, horizon));
  }
  return refillGas(s, totals, opts);
}

/** Whether a source's curve still equals its rule's (within 0.01 GW), or was edited by hand. */
export function ruleMatches(scenario: SupplyScenario, key: PlanRuleKey, baseYear: number, horizonYear: number): boolean {
  const src = scenario.sources.find((s) => s.key === key);
  if (!buildsCapacity(src)) return true;
  if (!src.enabled) return false;
  const fleet = interpolateCapacity(src.capacity, baseYear);
  const cap = capOf(scenario, key);
  const rule = (y: number) => Math.min(cap, fleet + ruleCapacity(src.rule, y));
  return yearRange(baseYear, horizonYear).every(
    (y) => Math.abs(interpolateCapacity(src.capacity, y) - rule(y)) <= 1.1 * POWER_STEP,
  );
}

/** הביקוש שאינו חשמל (נטו, J) בשנה. */
export interface FuelDemand {
  year: number;
  fuels: number;
  gas: number;
}

/** האספקה של טאב תכנון התרחישים: מקורות החשמל (לפי סדר הערימה) והדלקים והגז הישיר. */
export interface PlanSupply {
  /** מפתחות מקורות החשמל לפי סדר הערימה (מלמטה למעלה). */
  electricKeys: string[];
  /** מקורות החשמל, בצורה של model/supply.ts; energy ו-firmPower הם מה שמסופק בפועל (אחרי הקיצוץ). */
  electric: SupplyPoint[];
  /** הדלקים (נקיים, מימן, פוסיליים) והגז הישיר: J אנרגיה סופית; power ו-firmPower תמיד 0. */
  fuels: SupplyPoint[];
}

/**
 * האספקה לגרף של טאב תכנון התרחישים, מתוך תרחיש ההיצע המשותף: מקורות הכללים מלמטה, אחריהם שאר המקורות
 * הפעילים, והגז אחרון. כל מקור מספק רק עד הביקוש שעוד לא מכוסה (באנרגיה ובשיא); העודף מקוצץ מלמעלה
 * ו-power נשאר ההספק המותקן. הדלקים מתחלקים לפי planParams, והגז הישיר מסופק כולו בגז טבעי.
 */
export function planSupply(
  scenario: SupplyScenario,
  params: ScenarioPlanParams,
  years: number[],
  electric: DemandTotal[],
  fuels: FuelDemand[],
  horizonYear: number,
): PlanSupply {
  const enabled = scenario.sources.filter((s) => s.enabled);
  const rank = (k: string) => (isRuleKey(k) ? PLAN_RULE_KEYS.indexOf(k) : k === GAS_KEY ? 1000 : 100);
  const electricKeys = enabled
    .map((s, i) => ({ k: s.key, i }))
    .sort((a, b) => rank(a.k) - rank(b.k) || a.i - b.i)
    .map((x) => x.k);
  const raw = new Map(computeSupply(scenario, years).map((p) => [`${p.source}|${p.year}`, p]));
  const elecByYear = new Map(electric.map((t) => [t.year, t]));
  const fuelByYear = new Map(fuels.map((f) => [f.year, f]));
  const out: PlanSupply = { electricKeys, electric: [], fuels: [] };
  for (const year of years) {
    const d = elecByYear.get(year) ?? { energy: 0, peak: 0 };
    let energyLeft = d.energy;
    let peakLeft = d.peak;
    for (const key of electricKeys) {
      const p = raw.get(`${key}|${year}`) ?? { year, source: key, power: 0, energy: 0, firmPower: 0 };
      const energy = Math.min(p.energy, Math.max(0, energyLeft));
      const firmPower = Math.min(p.firmPower, Math.max(0, peakLeft));
      energyLeft -= energy;
      peakLeft -= firmPower;
      out.electric.push({ year, source: key, power: p.power, energy, firmPower });
    }
    const f = fuelByYear.get(year) ?? { fuels: 0, gas: 0 };
    out.fuels.push(...fuelSupplyPoints([{ year, energy: f.fuels }], params, horizonYear));
    out.fuels.push({ year, source: GAS_DIRECT_KEY, power: 0, energy: f.gas, firmPower: 0 });
  }
  return out;
}
