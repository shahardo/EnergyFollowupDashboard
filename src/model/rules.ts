import type { ScenarioPlanParams, SourceRule, SupplySource } from '../schema';
import { interpolateCapacity } from './supply';

/** The power channels a rule can build, bottom to top in the scenario stack. */
export const POWER_RULE_KEYS = ['solar', 'solar30', 'solar40', 'importElectricity', 'geothermal', 'fusion'] as const;
/** The fuel bands whose rule is a share of the fuel demand (fraction units), not a capacity. */
export const FUEL_RULE_KEYS = ['importClean', 'hydrogenImport'] as const;
/** The channels computed to fill what the others leave (their rule mode is `residual`). */
export const RESIDUAL_KEYS = ['gas', 'importFossil'] as const;

/** Smoothstep 0 → 1: the arc in which a channel enters before it settles on a constant rate. */
export const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/**
 * What a `rule`-mode rule has built by the end of `year` (W, or a fraction for a fuel band), without the existing fleet:
 * `initial` once from the start year, plus `rate` in every year from the start year (inclusive), each ramped in by
 * `smooth` over `rampYears` (0 = immediately), capped by `total`. Other modes build nothing.
 */
export function ruleCapacity(rule: SourceRule, year: number): number {
  if (rule.mode !== 'rule' || year < rule.start) return 0;
  let built = rule.initial;
  for (let t = rule.start; t <= year; t++) {
    built += rule.rate * (rule.rampYears > 0 ? smooth((t - rule.start + 1) / rule.rampYears) : 1);
  }
  return rule.total === undefined ? built : Math.min(built, rule.total);
}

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
  const share = ({ start, share: total }: { start: number; share: number }): SourceRule =>
    // share · linearShare(year, start, horizon): 0 in the start year, then equal steps up to `share` at the horizon.
    years.horizonYear <= start
      ? rule(start, total, 0, 0, total)
      : rule(start + 1, 0, total / (years.horizonYear - start), 0, total);
  const imp = p.importElectricity;
  const importRate = imp.step / imp.stepYears;
  return {
    solar: rule(years.baseYear + 1, 0, p.solar.slope, 0),
    solar30: rule(p.solar30.start, 0, p.solar30.slope, 0),
    solar40: rule(p.solar40.start, 0, p.solar40.slope, 0),
    // The rate counts in the start year, so the first year lands exactly on `step`.
    importElectricity: rule(imp.start, imp.step - importRate, importRate, 0, imp.steps * imp.step),
    geothermal: rule(p.geothermal.start, 0, p.geothermal.rate, p.geothermal.rampYears),
    fusion: rule(p.fusion.start, 0, p.fusion.rate, p.fusion.rampYears),
    importClean: share(p.cleanFuels),
    hydrogenImport: share(p.hydrogen),
    gas: residualRule(),
    importFossil: residualRule(),
  };
}

/**
 * The inverse of `rulesFromPlanParams`, for the views that still speak in `ScenarioPlanParams` (the scenario-planning
 * tab's sliders, the fuel mix): undefined when a rule is missing (the channel's points are the truth).
 */
export function planParamsFromRules(sources: SupplySource[]): ScenarioPlanParams | undefined {
  const ruleOf = (key: string) => {
    const r = sources.find((s) => s.key === key)?.rule;
    return r?.mode === 'rule' ? r : undefined;
  };
  const [solar, solar30, solar40, imp, geothermal, fusion, clean, hydrogen] = [
    ...POWER_RULE_KEYS,
    ...FUEL_RULE_KEYS,
  ].map(ruleOf);
  if (!solar || !solar30 || !solar40 || !imp || !geothermal || !fusion || !clean || !hydrogen) return undefined;
  const solarSource = sources.find((s) => s.key === 'solar')!;
  const baseYear = Math.min(...solarSource.capacity.map((c) => c.year));
  const step = imp.initial + imp.rate;
  const share = (r: SourceRule) => ({
    // Converted rules start one year after the plan's start year (see rulesFromPlanParams).
    start: r.rate > 0 || r.initial === 0 ? r.start - 1 : r.start,
    share: r.total ?? 0,
  });
  return {
    solar: { base: interpolateCapacity(solarSource.capacity, baseYear), slope: solar.rate },
    solar30: { start: solar30.start, slope: solar30.rate },
    solar40: { start: solar40.start, slope: solar40.rate },
    importElectricity: {
      start: imp.start,
      step,
      stepYears: imp.rate > 0 ? Math.max(1, Math.round(step / imp.rate)) : 5,
      steps: step > 0 ? Math.max(1, Math.round((imp.total ?? step) / step)) : 1,
    },
    geothermal: { start: geothermal.start, rate: geothermal.rate, rampYears: geothermal.rampYears },
    fusion: { start: fusion.start, rate: fusion.rate, rampYears: fusion.rampYears },
    cleanFuels: share(clean),
    hydrogen: share(hydrogen),
  };
}
