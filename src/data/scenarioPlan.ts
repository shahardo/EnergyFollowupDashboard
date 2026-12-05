import { planParamsFromRules, rulesFromPlanParams } from '../model/rules';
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

const BASE_YEAR = 2025;
const templateSolar = SupplyFileSchema.parse({
  ...policyDeclared,
  data: { ...policyDeclared.data, sources: policyDeclared.data.sources.map(withChannelDefaults) },
}).data.sources.find((s) => s.key === 'solar');
/** הסולארי המותקן בשנת הבסיס (W), מתבנית המדיניות (לא מהתרחישים שנבנים ממנה). */
const solarBase = templateSolar ? interpolateCapacity(templateSolar.capacity, BASE_YEAR) : 5.7e9;

/**
 * כללי תכנון התרחישים לכל מדיניות היצע (ערכי דוגמה, planPresets.json): ייחוס = מעט מתחדשות ויבוא מאוחר,
 * מוצהרת = ברירת המחדל, נבחנת = מתחדשות ודלקים נקיים מהר יותר. הגיאותרמיה נכנסת לאט (קשת של 10 שנים).
 * הסולארי בשנת הבסיס מגיע מתבנית המדיניות. תשעת תרחישי ההיצע המוכנים נבנים מהכללים האלה
 * (scripts/fit-supply-presets.ts), וגם השרת קורא את אותו קובץ.
 */
export const planPresets = Object.fromEntries(
  SupplyPresetSchema.options.map((p) => {
    const { solar, ...rest } = presetsJson[p];
    return [p, ScenarioPlanParamsSchema.parse({ ...rest, solar: { base: solarBase, slope: solar.slope } })];
  }),
) as Record<SupplyPreset, ScenarioPlanParams>;

/** ערכי ברירת המחדל (המדיניות המוצהרת). */
export const defaultPlanParams: ScenarioPlanParams = planPresets.declared;

/** The first and last year of a supply scenario, from its capacity points (the plan's base year and horizon). */
export function scenarioYears(s: { sources: { capacity: { year: number }[] }[] }): { baseYear: number; horizonYear: number } {
  const years = s.sources.flatMap((x) => x.capacity.map((c) => c.year));
  return { baseYear: years.length ? Math.min(...years) : BASE_YEAR, horizonYear: Math.max(2050, ...years) };
}

/** The scenario with the rules `params` stand for written onto its sources (a source the scenario lacks is skipped). */
export function withPlanParams<T extends SupplyScenario>(s: T, params: ScenarioPlanParams): T {
  const rules = rulesFromPlanParams(params, scenarioYears(s));
  return { ...s, sources: s.sources.map((x) => (rules[x.key] ? { ...x, rule: rules[x.key] } : x)) };
}

/**
 * The plan rules of a supply scenario as `ScenarioPlanParams` (the view the scenario-planning tab speaks): built from
 * its sources' rules; a legacy `planParams` still on the scenario wins; a scenario without rules gets its policy's.
 */
export const planParamsOf = (s: { sources: SupplyScenario['sources']; planParams?: ScenarioPlanParams; preset?: SupplyPreset }): ScenarioPlanParams =>
  s.planParams ?? planParamsFromRules(s.sources) ?? planPresets[s.preset ?? 'declared'];
