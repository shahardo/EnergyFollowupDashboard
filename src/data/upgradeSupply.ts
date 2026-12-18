import type { SupplyScenario, SupplySource } from '../schema';
import { rulesFromPlanParams } from '../model/rules';
import { baselineSupply } from './baseline';
import { mergeByBaseline } from './mergeByBaseline';
import { scenarioYears } from './scenarioPlan';

const LEGACY_IMPORT = 'import';
const SPLIT_IMPORT = ['importElectricity', 'importFossil', 'importClean'];
/** Channels that no longer exist: the 30% / 40% panels (rooftop PV and agro-PV took their place in the catalogue). */
const REMOVED_SOURCES = ['solar30', 'solar40'];
/** Earlier default labels of the solar channels and CSP: a saved source still carrying one is renamed to the catalogue's label. */
const LEGACY_LABELS: Record<string, string[]> = {
  solar: ['סולארי', 'סולארי (שדות וגגות)', 'פוטו-וולטאי – שדות', 'PV שדות'],
  solarRooftop: ['סולארי על גגות (תוספת)', 'פוטו-וולטאי – גגות'],
  solarAgro: ['פוטו-וולטאי אגרו', 'פוטו-וולטאי – אגרי (אגרו-PV)'],
  csp: ['תרמו-סולארי עם אגירה (CSP)'],
};

/** The economic and technical fields of a source (new in v2), which a source without a value gets from the base. */
const ECONOMIC_FIELDS = [
  'capitalCost',
  'capexTrend',
  'capexFloor',
  'fixedCost',
  'variableCost',
  'operatingLife',
  'efficiency',
  'inputFuel',
  'emissionFactor',
  'earliestYear',
  'realisticYear',
  'profile',
  'maxBuildRate',
  'landUse',
  'landUseImprovement',
  'rule',
] as const;

/** Fills in a source's missing economic fields from the source with the same key in the base; a source missing nothing is returned as is. */
function withEconomics(s: SupplySource, base: SupplySource | undefined): SupplySource {
  if (!base) return s;
  if (LEGACY_LABELS[s.key]?.includes(s.label) && s.label !== base.label) s = { ...s, label: base.label };
  const missing = ECONOMIC_FIELDS.filter((f) => s[f] === undefined && base[f] !== undefined);
  if (missing.length === 0) return s;
  return { ...s, ...Object.fromEntries(missing.map((f) => [f, base[f]])) };
}

/**
 * Brings a supply scenario from an earlier version up to the current source list:
 * the legacy `import` source becomes `importElectricity` (with its values); the removed 30% / 40% panel sources are
 * dropped; sources the scenario lacks (e.g. agro-PV) are added with the base's values; a source without the economic fields (a v1 file), `maxBuildRate` or a build
 * rule gets the base's; a legacy `planParams` (rules by group) becomes per-source `rule`s and is dropped.
 * The order is the base's; sources the base doesn't know stay at the end.
 * `base` is the preset to complete from (default: the declared policy). An up-to-date scenario is returned as it is.
 */
export function upgradeSupply(scenario: SupplyScenario, base: SupplyScenario = baselineSupply): SupplyScenario {
  let sources = scenario.sources;
  let fillPriority = scenario.fillPriority;
  const has = (k: string) => sources.some((s) => s.key === k);

  if (REMOVED_SOURCES.some(has)) {
    sources = sources.filter((s) => !REMOVED_SOURCES.includes(s.key));
    fillPriority = fillPriority.filter((k) => !REMOVED_SOURCES.includes(k));
  }

  if (has(LEGACY_IMPORT) && !SPLIT_IMPORT.some(has)) {
    const label = base.sources.find((s) => s.key === 'importElectricity')?.label ?? 'importElectricity';
    sources = sources.map((s) => (s.key === LEGACY_IMPORT ? { ...s, key: 'importElectricity', label } : s));
    fillPriority = fillPriority.map((k) => (k === LEGACY_IMPORT ? 'importElectricity' : k));
  }

  // A legacy `planParams` (rules by group) becomes the per-source rules; it is then dropped.
  if (scenario.planParams) {
    const rules = rulesFromPlanParams(scenario.planParams, scenarioYears({ sources }));
    sources = sources.map((s) => (rules[s.key] ? { ...s, rule: rules[s.key] } : s));
  }
  const byKey = new Map(base.sources.map((s) => [s.key, s]));
  const filled = sources.map((s) => withEconomics(s, byKey.get(s.key)));
  if (filled.some((s, i) => s !== sources[i])) sources = filled;
  const merged = mergeByBaseline(sources, base.sources);
  const dropParams = scenario.planParams !== undefined;
  if (merged === scenario.sources && !dropParams) return scenario;
  const rest = { ...scenario };
  delete rest.planParams;
  return { ...rest, sources: merged, fillPriority };
}
