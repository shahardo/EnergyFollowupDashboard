import type { CapacityPoint, SourceRule, SupplyScenario, SupplySource } from '../schema';
import type { DemandTotal } from './demand';
import { fuelRulesOf, fuelSupplyPoints } from './carriers';
import { POWER_STEP, roundPower, roundUpPower, sumByYear } from './math';
import { POWER_RULE_KEYS, isFuelRuleKey, ruleCapacity } from './rules';
import { computeSupply, interpolateCapacity, type SupplyPoint } from './supply';
import { SECONDS_PER_YEAR } from './units';
import { yearRange } from './years';

/** A power channel a rule builds (`POWER_RULE_KEYS`: bottom to top in the stack). */
export type PlanRuleKey = (typeof POWER_RULE_KEYS)[number];
/** The channel that fills what the others leave. */
export const GAS_KEY = 'gas';
/** The key of natural gas for direct use (not for electricity generation). */
export const GAS_DIRECT_KEY = 'gasDirect';

/** Whether a key is a power channel built by a rule (not a fuel mix). */
export const isRuleKey = (key: string): key is PlanRuleKey => (POWER_RULE_KEYS as readonly string[]).includes(key);

/** Replaces one source's curve (and enables it). */
const withCurve = (s: SupplyScenario, key: string, capacity: CapacityPoint[]): SupplyScenario => ({
  ...s,
  sources: s.sources.map((x) => (x.key === key ? { ...x, capacity, enabled: true } : x)),
});

/** A source's total capacity cap in the scenario (W; Infinity when none). */
const capOf = (s: SupplyScenario, key: string) => s.sources.find((x) => x.key === key)?.maxPower ?? Infinity;

/** Whether a source is a power channel in rule mode (the fuel bands' rules are shares, not capacity). */
const buildsCapacity = (src: SupplySource | undefined): src is SupplySource & { rule: SourceRule } =>
  !!src?.rule && src.rule.mode === 'rule' && !isFuelRuleKey(src.key);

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
  const byYear = sumByYear(
    others,
    () => ({ energy: 0, firm: 0 }),
    (v, p) => {
      v.energy += p.energy;
      v.firm += p.firmPower;
    },
  );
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
    for (let i = need.length - 2; i >= locked; i--) power[i] = Math.max(need[i]!, power[i + 1]! - rate);
    for (let i = locked; i < need.length; i++) {
      const cap = power[i - 1]! + rate;
      if (power[i]! > cap) power[i] = cap;
      if (need[i]! > power[i]!) rateShort.push({ year: years[i]!, power: need[i]! - power[i]! });
    }
  }
  // One entry per year: the build-rate gap and the unservable term, whichever is larger.
  const gap = new Map(rateShort.map((x) => [x.year, x.power]));
  years.forEach((year, i) => {
    if (blocked[i]! > 0) gap.set(year, Math.max(gap.get(year) ?? 0, blocked[i]!));
  });
  const shortfall: GasShortfall[] = years.filter((y) => gap.has(y)).map((year) => ({ year, power: gap.get(year)! }));
  const curve = years.map((year, i) => ({ year, power: power[i]! }));
  return { scenario: withCurve(scenario, GAS_KEY, curve), shortfall };
}

/** `fillGas` without the shortfall: the scenario with the gas curve refilled. */
export const refillGas = (scenario: SupplyScenario, totals: DemandTotal[], opts: GasFillOptions = {}): SupplyScenario =>
  fillGas(scenario, totals, opts).scenario;

/** The demand's base and horizon years. */
const span = (totals: DemandTotal[]) => ({ base: totals[0]!.year, horizon: totals[totals.length - 1]!.year });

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

/** The non-electric demand (net, J) in a year. */
export interface FuelDemand {
  year: number;
  fuels: number;
  gas: number;
}

/** The supply of the scenario planning tab: the electricity sources (in stack order), and the fuels and direct gas. */
export interface PlanSupply {
  /** The electricity source keys in stack order (bottom to top). */
  electricKeys: string[];
  /** The electricity sources, in the form of model/supply.ts; energy and firmPower are what is actually supplied (after the cut). */
  electric: SupplyPoint[];
  /** The fuels (clean, hydrogen, fossil) and direct gas: J of final energy; power and firmPower are always 0. */
  fuels: SupplyPoint[];
}

/**
 * The supply for the scenario planning tab's chart, from the shared supply scenario: the rule sources at the bottom, then the other enabled
 * sources, and gas last (the stacking order). When the sources together exceed the demand in a year (energy or peak), every source is scaled down
 * by the same factor, so the total equals the demand; power stays the installed power. The fuels are divided by the rules of
 * the fuel sources (importClean, hydrogenImport; a source with no rule: it has no share), and direct gas is supplied entirely by natural gas.
 */
export function planSupply(
  scenario: SupplyScenario,
  years: number[],
  electric: DemandTotal[],
  fuels: FuelDemand[],
): PlanSupply {
  const enabled = scenario.sources.filter((s) => s.enabled);
  const rank = (k: string) => (isRuleKey(k) ? POWER_RULE_KEYS.indexOf(k) : k === GAS_KEY ? 1000 : 100);
  const electricKeys = enabled
    .map((s, i) => ({ k: s.key, i }))
    .sort((a, b) => rank(a.k) - rank(b.k) || a.i - b.i)
    .map((x) => x.k);
  const raw = new Map(computeSupply(scenario, years).map((p) => [`${p.source}|${p.year}`, p]));
  const elecByYear = new Map(electric.map((t) => [t.year, t]));
  const fuelByYear = new Map(fuels.map((f) => [f.year, f]));
  const out: PlanSupply = { electricKeys, electric: [], fuels: [] };
  const fuelRules = fuelRulesOf(scenario.sources);
  for (const year of years) {
    const d = elecByYear.get(year) ?? { energy: 0, peak: 0 };
    const pts = electricKeys.map(
      (key) => raw.get(`${key}|${year}`) ?? { year, source: key, power: 0, energy: 0, firmPower: 0 },
    );
    // Surplus generation is cut from every source in proportion (energy and firm power each by their own factor).
    const energyTotal = pts.reduce((a, p) => a + p.energy, 0);
    const firmTotal = pts.reduce((a, p) => a + p.firmPower, 0);
    const kEnergy = energyTotal > d.energy ? Math.max(0, d.energy) / energyTotal : 1;
    const kFirm = firmTotal > d.peak ? Math.max(0, d.peak) / firmTotal : 1;
    for (const p of pts) {
      out.electric.push({ year, source: p.source, power: p.power, energy: p.energy * kEnergy, firmPower: p.firmPower * kFirm });
    }
    const f = fuelByYear.get(year) ?? { fuels: 0, gas: 0 };
    out.fuels.push(...fuelSupplyPoints([{ year, energy: f.fuels }], fuelRules));
    out.fuels.push({ year, source: GAS_DIRECT_KEY, power: 0, energy: f.gas, firmPower: 0 });
  }
  return out;
}
