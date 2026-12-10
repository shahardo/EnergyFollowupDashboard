import { rulesFromPlanParams } from '../model/rules';
import { interpolateCapacity } from '../model/supply';
import {
  ScenarioPlanParamsSchema,
  SupplyFileSchema,
  SupplyPresetSchema,
  type ScenarioPlanParams,
  type SupplyPreset,
  type SupplyScenario,
} from '../schema';
import { withChannelDefaults } from './catalog';
import presetsJson from './planPresets.json';
import policyDeclared from './policies/supply-declared.json';

/**
 * The planning window the rules in `planPresets.json` were authored for. A supply scenario has no base year or horizon
 * of its own, so `scenarioYears` takes its first capacity point and at least `PLAN_HORIZON_YEAR`, or the window itself.
 */
export const PLAN_BASE_YEAR = 2025;
export const PLAN_HORIZON_YEAR = 2050;
/** The fleet of PV fields (W) used when the declared template has no `solar` source: the base-year fleet, ~5.7 GW. */
const FALLBACK_SOLAR_BASE_W = 5.7e9;
const templateSolar = SupplyFileSchema.parse({
  ...policyDeclared,
  data: { ...policyDeclared.data, sources: policyDeclared.data.sources.map(withChannelDefaults) },
}).data.sources.find((s) => s.key === 'solar');
/** The solar installed in the base year (W), from the policy template (not from the scenarios built from it). */
const solarBase = templateSolar ? interpolateCapacity(templateSolar.capacity, PLAN_BASE_YEAR) : FALLBACK_SOLAR_BASE_W;

/**
 * The scenario plan rules for each supply policy (sample values, planPresets.json): reference = little renewables and late imports,
 * declared = the default, tested = renewables and clean fuels faster. Geothermal enters slowly (a 10-year arc).
 * The base-year solar comes from the policy template. The nine ready-made supply scenarios are built from these rules
 * (scripts/fit-supply-presets.ts), and the server reads the same file too.
 */
export const planPresets = Object.fromEntries(
  SupplyPresetSchema.options.map((p) => {
    const { solar, ...rest } = presetsJson[p];
    return [p, ScenarioPlanParamsSchema.parse({ ...rest, solar: { base: solarBase, slope: solar.slope } })];
  }),
) as Record<SupplyPreset, ScenarioPlanParams>;

/** The default values (the declared policy). */
export const defaultPlanParams: ScenarioPlanParams = planPresets.declared;

/** The first and last year of a supply scenario, from its capacity points (the plan's base year and horizon). */
export function scenarioYears(s: { sources: { capacity: { year: number }[] }[] }): { baseYear: number; horizonYear: number } {
  const years = s.sources.flatMap((x) => x.capacity.map((c) => c.year));
  return { baseYear: years.length ? Math.min(...years) : PLAN_BASE_YEAR, horizonYear: Math.max(PLAN_HORIZON_YEAR, ...years) };
}

/**
 * The scenario with the rules `params` stand for written onto its sources (a source the scenario lacks is skipped).
 * `only` limits it to those source keys: the other rules stay as they are (a rule edited beyond what `ScenarioPlanParams`
 * can say would be lost otherwise). A rule detached from its channel (points mode) stays detached.
 */
export function withPlanParams<T extends SupplyScenario>(s: T, params: ScenarioPlanParams, only?: string[]): T {
  const rules = rulesFromPlanParams(params, scenarioYears(s));
  return {
    ...s,
    sources: s.sources.map((x) => {
      const rule = rules[x.key];
      if (!rule || (only && !only.includes(x.key))) return x;
      return { ...x, rule: x.rule?.mode === 'points' ? { ...rule, mode: 'points' as const } : rule };
    }),
  };
}
