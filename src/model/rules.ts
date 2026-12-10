import type { ScenarioPlanParams, SourceRule, SupplySource } from '../schema';
import { clamp } from './math';

/** The power channels a rule can build, bottom to top in the scenario stack. */
export const POWER_RULE_KEYS = ['solar', 'solarRooftop', 'solarAgro', 'importElectricity', 'geothermal', 'fusion'] as const;
/** Whether a source key is a fuel band (its rule is a share of the fuel demand, not a capacity). */
export const isFuelRuleKey = (key: string): boolean => (FUEL_RULE_KEYS as readonly string[]).includes(key);

/** The fuel bands whose rule is a share of the fuel demand (fraction units), not a capacity. */
export const FUEL_RULE_KEYS = ['importClean', 'hydrogenImport'] as const;

/** Smoothstep 0 → 1: the arc in which a channel enters before it settles on a constant rate. */
export const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** The share (0..1) of a year's `rate` that is in force in year `t`: the smooth arc over `rampYears`, 1 without a ramp. */
const rampAt = (rule: SourceRule, t: number): number =>
  rule.rampYears > 0 ? smooth((t - rule.start + 1) / rule.rampYears) : 1;

/**
 * What a `rule`-mode rule has built by the end of `year` (W, or a fraction for a fuel band), without the existing fleet:
 * `initial` once from the start year, plus `rate` in every year from the start year (inclusive), each ramped in by
 * `smooth` over `rampYears` (0 = immediately), capped by `total`. Other modes build nothing.
 */
export function ruleCapacity(rule: SourceRule, year: number): number {
  if (rule.mode !== 'rule' || year < rule.start) return 0;
  let built = rule.initial;
  for (let t = rule.start; t <= year; t++) {
    built += rule.rate * rampAt(rule, t);
  }
  return rule.total === undefined ? built : Math.min(built, rule.total);
}

/**
 * The sum of the ramp factors of `rate` from the start year to `year`: what one W/yr of rate has built by then.
 * Exported for tests.
 */
export function rateFactor(rule: SourceRule, year: number): number {
  let sum = 0;
  for (let t = rule.start; t <= year; t++) sum += rampAt(rule, t);
  return sum;
}

/**
 * The rule with the same shape (start year, ramp) that has built `target` (W, without the existing fleet) by the end of
 * `year`: `initial`, `rate` and `total` all scale by `target / built`, so every year scales alike. A rule that has built
 * nothing by then (rate 0) takes its `rate` from the target instead. The main slider of a rule channel uses it.
 */
export function retargetRule(rule: SourceRule, year: number, target: number): SourceRule {
  const built = ruleCapacity(rule, year);
  if (built > 0) {
    const k = Math.max(0, target) / built;
    return {
      ...rule,
      initial: rule.initial * k,
      rate: rule.rate * k,
      ...(rule.total === undefined ? {} : { total: rule.total * k }),
    };
  }
  const factor = rateFactor(rule, year);
  return {
    ...rule,
    rate: factor > 0 ? Math.max(0, target - rule.initial) / factor : rule.rate,
    ...(rule.total !== undefined && target > rule.total ? { total: target } : {}),
  };
}

/**
 * The rule offered to a channel that has none when the user switches it to rule mode: from its earliest build year (or the
 * year after the base year), 0.5 GW a year (less when its `maxBuildRate` is lower), immediately at that rate.
 */
export function defaultRule(source: Pick<SupplySource, 'earliestYear' | 'maxBuildRate'>, baseYear: number): SourceRule {
  const rate = Math.min(DEFAULT_RULE_RATE, source.maxBuildRate ?? DEFAULT_RULE_RATE);
  return rule(Math.max(source.earliestYear ?? 0, baseYear + 1), 0, rate, 0);
}

/** The rate (W/yr) of a default rule: 0.5 GW a year. */
const DEFAULT_RULE_RATE = 5e8;

/** A rule with its keys in schema order (the saved files and both engines write them in this order). */
const rule = (start: number, initial: number, rate: number, rampYears: number, total?: number): SourceRule => ({
  mode: 'rule',
  start,
  initial,
  rate,
  rampYears,
  ...(total === undefined ? {} : { total }),
});

/** The rule of a residual channel: nothing to configure, the amount is computed. */
const residualRule = (): SourceRule => ({ mode: 'residual', start: 0, initial: 0, rate: 0, rampYears: 0 });

/** The rules a `ScenarioPlanParams` stands for, by source key; `years` are the scenario's first and last year. */
export function rulesFromPlanParams(
  p: ScenarioPlanParams,
  years: { baseYear: number; horizonYear: number },
): Record<string, SourceRule> {
  const imp = p.importElectricity;
  const importRate = imp.step / imp.stepYears;
  return {
    solar: rule(years.baseYear + 1, 0, p.solar.slope, 0),
    solarRooftop: rule(p.solarRooftop.start, 0, p.solarRooftop.slope, 0),
    solarAgro: rule(p.solarAgro.start, 0, p.solarAgro.slope, 0),
    // The rate counts in the start year, so the first year lands exactly on `step`.
    importElectricity: rule(imp.start, imp.step - importRate, importRate, 0, imp.steps * imp.step),
    geothermal: rule(p.geothermal.start, 0, p.geothermal.rate, p.geothermal.rampYears),
    fusion: rule(p.fusion.start, 0, p.fusion.rate, p.fusion.rampYears),
    importClean: fuelBandRule(p.cleanFuels.share, p.cleanFuels.start, years.horizonYear),
    hydrogenImport: fuelBandRule(p.hydrogen.share, p.hydrogen.start, years.horizonYear),
    gas: residualRule(),
    importFossil: residualRule(),
  };
}

/**
 * The rule of a fuel band (clean fuels, hydrogen): a linear ramp from 0 in `start` to `share` of the fuel demand at
 * `horizonYear`, `share · linearShare(year, start, horizon)`. The rate counts in its first year, so the rule starts a year
 * after `start`; a `start` at or after the horizon is a step to `share` in `start`.
 */
export function fuelBandRule(share: number, start: number, horizonYear: number): SourceRule {
  // share · linearShare(year, start, horizon): 0 in the start year, then equal steps up to `share` at the horizon.
  return horizonYear <= start
    ? rule(start, share, 0, 0, share)
    : rule(start + 1, 0, share / (horizonYear - start), 0, share);
}

/** What the fuel band's slider shows: its share of the fuel demand at the horizon and its start year (the last year without a share). */
export function fuelBandOf(r: SourceRule, horizonYear: number): { share: number; start: number } {
  const reached = fuelShareAt(r, horizonYear);
  // a rule built by `fuelBandRule` ends exactly on its total, up to float sums
  const share = r.total !== undefined && Math.abs(reached - r.total) < 1e-9 ? r.total : reached;
  // a ramp starts a year after its `start`; only the step form (`start` at or after the horizon) has its share from the first year
  return { share, start: r.initial > 0 ? r.start : r.start - 1 };
}

/**
 * The share of the fuel demand a fuel band supplies in `year` (0..1); no rule = no share. A detached band (points mode)
 * keeps its fields and still stands for its share, since its rule is the only place the share is stored.
 */
export function fuelShareAt(r: SourceRule | undefined, year: number): number {
  if (!r || r.mode === 'residual') return 0;
  return clamp(ruleCapacity({ ...r, mode: 'rule' }, year), 0, 1);
}
