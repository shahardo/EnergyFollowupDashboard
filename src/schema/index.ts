/**
 * Zod schemas of all the data: the single source of the types (z.infer), and validation of files that are opened
 * and of state saved in localStorage.
 *
 * Units (the v2 format): everything in base SI, energy in J, power in W, CO₂ in kg, money in $, and shares, growth, efficiency
 * and feasibility as fractions (0.02, not 2%). Conversion to display units is in model/units.ts. Files in the v1 format (TWh / GW / %)
 * are converted on load (io/migrateV1.ts).
 */
import { z } from 'zod';

const fraction = z.number().min(0).max(1);
/** A yearly growth rate (fraction per year): above -100% and at most +100% (a larger one overflows `(1 + g)^t`). */
const growthRate = z.number().gt(-1).lte(1);
/** A calendar year the model can work with. Bounds every year field, so no request can ask for a billion-year loop. */
export const Year = z.number().int().min(2000).max(2100);
/** A rule's start year: 0 is allowed (a `residual` rule has no start year of its own). */
const RuleYear = z.number().int().min(0).max(2100);

// ---------- demand ----------
/** One year of a sector's demand read from a data file (J of final energy per carrier). */
export const DemandSeriesPointSchema = z.object({
  year: Year,
  /** Electricity (J). */
  electricity: z.number().nonnegative(),
  /** Liquid fuels, LPG, hydrogen and other non-gas fuels (J, final energy). */
  fuels: z.number().nonnegative(),
  /** Natural gas used directly, not for power (J). */
  gas: z.number().nonnegative(),
});

/**
 * Yearly demand from a data file (e.g. the demand-model workbook), sorted by year. When present it replaces the base
 * value and the growth curve: the value in a year is interpolated linearly between the points (held flat outside
 * them), and the growth rate, curve and efficiency rate act as an extra adjustment on top (none when they are 0).
 */
export const DemandSeriesSchema = z
  .array(DemandSeriesPointSchema)
  .min(1)
  .max(200)
  .refine((pts) => pts.every((pt, i) => i === 0 || pt.year >= pts[i - 1]!.year), 'series must be sorted by year');

/**
 * A sub-sector (for example private transport): a share of the sector's base value in electricity and in non-electric demand, and its own growth
 * (if missing: the sector's). The sector total is the sum of its sub-sectors.
 */
export const SubSectorSchema = z.object({
  key: z.string().min(1),
  label: z.string(),
  /** The share of the sector's base electricity (0..1). */
  elecShare: fraction,
  /** The share of the sector's non-electric demand (0..1), constant over the years. */
  fuelShare: fraction,
  /** Annual growth (a fraction per year) of the sub-sector's electricity. If missing: the sector's. */
  growthRate: growthRate.optional(),
  /** Yearly demand of the sub-sector from a data file (see DemandSeriesSchema). */
  series: DemandSeriesSchema.optional(),
});

/**
 * The end-use technology of one carrier (electricity, fuels, gas) of a sector in the OSeMOSYS model. Every field is an
 * override of the sector's kind (energySystem.json `endUse`); missing = the kind's value.
 */
export const EndUseSpecSchema = z.object({
  /** Useful output per J of the carrier, relative to the electric technology (a fraction; 1 = as efficient). */
  efficiency: z.number().gt(0).optional(),
  /** Capital cost ($ per W of useful-output capacity). Only in kinds where the model chooses the carrier mix. */
  capitalCost: z.number().nonnegative().optional(),
  /** Fixed cost ($ per W of useful-output capacity per year). */
  fixedCost: z.number().nonnegative().optional(),
  /** Operating life (years): the base-year fleet retires linearly over it. */
  operatingLife: z.number().int().positive().optional(),
  /** Average yearly use of the capacity (0..1): it sizes the base-year fleet. */
  capacityFactor: z.number().gt(0).max(1).optional(),
});

/** A demand sector: a base value, a growth rate and shape, annual efficiency and a load factor (for the energy–peak ratio). */
export const SectorDemandSchema = z.object({
  key: z.string().min(1),
  label: z.string(),
  /** The electricity demand in the base year (J). */
  baseEnergy: z.number().nonnegative(),
  /** Annual growth (a fraction per year). */
  growthRate: growthRate,
  curve: z.enum(['linear', 'exp', 's']),
  sMidYear: Year.optional(),
  /** The sector's annual efficiency (a fraction per year). */
  efficiencyRate: fraction,
  /** load factor: mean energy divided by peak (0..1]. */
  loadFactor: z.number().gt(0).max(1),
  /** Non-electric demand (final energy). If missing, the sector is electric only. */
  nonElectric: z
    .object({
      /** Fuels (liquid, LPG) in the base year (J, final energy). */
      fuels: z.number().nonnegative(),
      /** Natural gas for direct use (not for electricity generation) in the base year (J). */
      gas: z.number().nonnegative(),
      /** Annual growth (a fraction per year), compounded. */
      growthRate: growthRate,
      /** J of fuel saved for every J of electricity added in the sector (electrification, for example an electric vehicle). */
      electrifyOffset: z.number().nonnegative().optional(),
    })
    .optional(),
  /** Sub-sectors (for example the five transport types). If present, the sector's electricity is their sum. */
  subSectors: z.array(SubSectorSchema).max(100).optional(),
  /**
   * Yearly demand from a data file (see DemandSeriesSchema). Electricity comes from it (or from the sub-sectors' own
   * series), fuels and gas too (then nonElectric holds only their extra growth rate; no electrification offset).
   */
  series: DemandSeriesSchema.optional(),
  /** OSeMOSYS end-use overrides per carrier (efficiency, cost, life): the sector's kind supplies the rest. */
  endUse: z
    .object({ electricity: EndUseSpecSchema.optional(), fuels: EndUseSpecSchema.optional(), gas: EndUseSpecSchema.optional() })
    .optional(),
});

/** The maximum fraction of efficiency or saving. */
export const MEASURE_MAX = 0.4;

/** Demand reductions: the fraction reached at the horizon year. */
export const MeasuresSchema = z.object({
  /** Energy efficiency: the same service with less energy (appliances, buildings, engines). */
  efficiency: z.number().min(0).max(MEASURE_MAX),
  /** Energy saving: lower consumption (behaviour, conservation). */
  saving: z.number().min(0).max(MEASURE_MAX),
});

/** The ready-made demand scenarios: low, medium, high. */
export const DemandPresetSchema = z.enum(['low', 'medium', 'high']);
/** The ready-made supply scenarios: reference (business as usual), declared policy, tested policy (net-zero emissions). */
export const SupplyPresetSchema = z.enum(['reference', 'declared', 'tested']);

/** A demand scenario: the year range, the sectors and the reductions. */
export const DemandScenarioSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    /** The ready-made scenario the file belongs to. If missing, it is loaded into the active scenario. */
    preset: DemandPresetSchema.optional(),
    baseYear: Year,
    horizonYear: Year,
    sectors: z.array(SectorDemandSchema).max(100),
    /** Demand reductions: the fraction reached at the horizon year, built up gradually from the base year. If missing, no reduction. */
    measures: MeasuresSchema.optional(),
  })
  .refine((s) => s.horizonYear > s.baseYear, {
    message: 'שנת האופק חייבת להיות אחרי שנת הבסיס',
  });

// ---------- scenario planning ----------
/** A source that rises at a constant rate (W per year) from a start year. */
const SlopeSchema = z.object({ start: Year, slope: z.number().min(0) });
/** A source that enters in a rising arc (rampYears) and settles at a constant build rate (W per year). */
const RampSchema = z.object({ start: Year, rate: z.number().min(0), rampYears: z.number().min(0) });
/** A fuel whose share of fuel demand rises linearly from the start year to share at the horizon year. */
const ShareSchema = z.object({ start: Year, share: fraction });

/** The parameters of the scenario planning tab: the supply fill rules (electricity and fuels). */
export const ScenarioPlanParamsSchema = z.object({
  /** Solar: the power in the base year (W) and a constant annual addition (W per year). */
  solar: z.object({ base: z.number().min(0), slope: z.number().min(0) }),
  /** Rooftop PV: addition from the start year (W per year). (Was the "30% panels" group, `solar30`.) */
  solarRooftop: SlopeSchema,
  /** Agro-PV: addition from the start year (W per year). (Was the "40% panels" group, `solar40`.) */
  solarAgro: SlopeSchema,
  /** Electricity import: step (W) in the start year, plus step every stepYears, up to steps steps. */
  importElectricity: z.object({
    start: Year,
    step: z.number().min(0),
    stepYears: z.number().int().min(1),
    steps: z.number().int().min(1),
  }),
  geothermal: RampSchema,
  fusion: RampSchema,
  cleanFuels: ShareSchema,
  hydrogen: ShareSchema,
});

/** A legacy `planParams` with the 30% / 40% panel groups (`solar30`, `solar40`) read as rooftop / agro-PV. */
function renameLegacyPlanGroups(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || !('solar30' in value || 'solar40' in value)) return value;
  const { solar30, solar40, ...rest } = value as Record<string, unknown>;
  return { ...rest, solarRooftop: solar30, solarAgro: solar40 };
}

// ---------- supply ----------
/**
 * How a channel's stored capacity curve (or, for the fuel bands, its share of the fuel demand) is produced:
 * `rule` = built by the rule below, `points` = the stored curve is the truth, `residual` = computed to fill what the other
 * channels leave (gas, fossil-fuel import). A source without a `rule` is in `points` mode.
 */
export const RuleModeSchema = z.enum(['rule', 'points', 'residual']);

/**
 * A build-out rule: from `start` on, the channel adds `rate` every year (the rate counts in the start year itself,
 * ramped in by a smoothstep over `rampYears`; 0 = immediately), plus `initial` once in the start year, capped by `total`.
 * Units: W and W/yr for a power channel, fraction and fraction/yr for the fuel bands (importClean, hydrogenImport).
 * The channel's existing fleet (its capacity in the first year) is held flat and the rule is added on top.
 */
export const SourceRuleSchema = z.object({
  mode: RuleModeSchema,
  start: RuleYear,
  initial: z.number().min(0),
  rate: z.number().min(0),
  rampYears: z.number().min(0),
  /** Cap on what the rule builds (W or fraction); missing = unbounded. */
  total: z.number().min(0).optional(),
});

/** An anchor point of installed power (W) in a given year; between the points there is linear interpolation. */
export const CapacityPointSchema = z.object({
  year: Year,
  power: z.number().nonnegative(),
});

/**
 * A supply source: the power points, CF (for energy), capacity credit (for peak) and a retirement year, plus the economic and
 * technical data the OSeMOSYS model needs (optional; in the ready-made scenarios all have sample values).
 */
export const SupplySourceSchema = z.object({
  key: z.string().min(1),
  label: z.string(),
  enabled: z.boolean(),
  renewable: z.boolean(),
  capacity: z.array(CapacityPointSchema).min(1).max(200),
  capacityFactor: fraction,
  capacityCredit: fraction,
  retireYear: Year.optional(),
  /** A total power cap (W) that the auto-fill will not exceed. If not set, there is no cap. */
  maxPower: z.number().nonnegative().optional(),
  /** Capital cost ($ per W of power). */
  capitalCost: z.number().nonnegative().optional(),
  /** Fixed operating cost ($ per W per year). */
  fixedCost: z.number().nonnegative().optional(),
  /** Variable operating cost ($ per J of output; without the fuel price, which comes from the fuel source). */
  variableCost: z.number().nonnegative().optional(),
  /** Lifetime (years). */
  operatingLife: z.number().int().positive().optional(),
  /** Efficiency: output divided by the fuel energy (only when there is an inputFuel; also primary energy in the toe display). */
  efficiency: z.number().gt(0).optional(),
  /** The fuel the source consumes (a commodity in the model, for example NaturalGas). If missing: no fuel (solar, wind, electricity import). */
  inputFuel: z.string().optional(),
  /** Life-cycle emissions (kg CO₂eq per J of output). */
  emissionFactor: z.number().optional(),
  /** The first year new capacity can be built (the OSeMOSYS model, and the optimistic start in the priority tab). */
  earliestYear: Year.optional(),
  /**
   * The realistic first year of new build (the priority tab slides the start from `earliestYear` to this one as the
   * feasibility weight grows). Missing = same as `earliestYear`. Not used by the OSeMOSYS model.
   */
  realisticYear: Year.optional(),
  /** The shape of availability over the day and season: a profile name from energySystem.json (default: constant). */
  profile: z.string().optional(),
  /** The most new capacity the channel can add in one year (W/yr): limits the gas filler and the OSeMOSYS build. */
  maxBuildRate: z.number().nonnegative().optional(),
  /**
   * Land the channel occupies per W of installed power, for capacity built in the base year (m² per W; 0.0125 = 12.5
   * dunam per MW). Missing = no land use is counted.
   */
  landUse: z.number().nonnegative().optional(),
  /**
   * The yearly drop of the land footprint of newly built capacity (fraction per year after the base year: the footprint
   * of capacity built in year y is `landUse × (1 − landUseImprovement)^(y − baseYear)`). Missing = no improvement.
   */
  landUseImprovement: fraction.optional(),
  /** The channel's build-out rule (see SourceRuleSchema). Missing = the stored capacity points are the truth. */
  rule: SourceRuleSchema.optional(),
});

/**
 * The smallest values the UI and the stores accept for a source's economics fields. The schema rejects the values below
 * them (`operatingLife` must be a positive integer, `efficiency` above 0), and a file or saved state holding one fails
 * to load, so no edit may produce it.
 */
export const ECONOMICS_LIMITS = {
  operatingLife: { min: 1 },
  /** Fraction: 1%. */
  efficiency: { min: 0.01 },
} as const;

/** A supply scenario: the sources and the auto-fill order (fillPriority, source keys). */
export const SupplyScenarioSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** The ready-made scenario the file belongs to. If missing, it is loaded into the active scenario. */
  preset: SupplyPresetSchema.optional(),
  /** The demand scenario the supply was fitted to. Together with preset it decides the scenario's place. If missing: the selected demand. */
  demandPreset: DemandPresetSchema.optional(),
  /** The id of the demand scenario the supply was built for (for a mismatch warning). */
  demandScenarioRef: z.string().optional(),
  sources: z.array(SupplySourceSchema).max(100),
  fillPriority: z.array(z.string()).max(100),
  /**
   * Legacy (before the per-source `rule`): the scenario-planning rules by group. Read only to convert an old file or
   * saved state (`upgradeSupply` turns it into per-source rules and drops it); never written.
   */
  planParams: z.preprocess(renameLegacyPlanGroups, ScenarioPlanParamsSchema).optional(),
});

// ---------- Model assumptions (OSeMOSYS runs) ----------
/**
 * A carbon price path: `price` ($ per kg CO₂eq, SI; the UI shows $/t) at anchor years, sorted by year, linear between
 * points, flat after the last and 0 before the first. No points = no carbon price.
 */
export const CarbonPriceSchema = z
  .object({
    points: z.array(z.object({ year: z.number().int().min(2000).max(2100), price: z.number().nonnegative().finite() })),
  })
  .refine((p) => p.points.every((pt, i) => i === 0 || pt.year > p.points[i - 1]!.year), 'points must be sorted by year');

/**
 * Settings of an optimisation run that override the sample system in `energySystem.json`. Each field is optional and a
 * missing one keeps the sample value; the overrides are model settings, not scenario content (never saved in scenario
 * files). They go in the run request and are saved with the run.
 */
export const SystemOverridesSchema = z.object({
  /** Real discount rate (fraction, 0..0.3). */
  discountRate: z.number().min(0).max(0.3).optional(),
  /** Planning reserve factor on the highest timeslice's electricity production (1..3). */
  reserveMargin: z.number().min(1).max(3).optional(),
  /** The carbon price path ($/kg), charged on every emission in the model. */
  carbonPrice: CarbonPriceSchema.optional(),
  /** Fuel import prices by commodity ($ per J of fuel), in the base year. */
  fuelPrices: z.record(z.string(), z.number().nonnegative().finite()).optional(),
  /**
   * Fuel import prices in the horizon year ($ per J): the price changes linearly from the base-year price. A fuel
   * without an entry keeps its base-year price throughout.
   */
  fuelPricesEnd: z.record(z.string(), z.number().nonnegative().finite()).optional(),
  /**
   * The most natural gas the model may use in one year (m³ per year, SI; the UI shows BCM/y), for power and for direct
   * use. Missing = no limit. Applies to the natural-gas import (LNG is a separate import).
   */
  gasAnnualMax: z.number().nonnegative().finite().optional(),
  /**
   * The total natural gas available over the whole model period, from the base year on (m³, SI; the UI shows BCM):
   * a finite reserve the model rations across the years. Missing = no limit.
   */
  gasTotalMax: z.number().nonnegative().finite().optional(),
  /**
   * The net CO₂ emissions of the horizon year as a fraction of the base year's (0 = net zero, 1 = no cut; missing = no
   * target). The model caps the net emissions of each year after the history years on a straight line down to it.
   */
  emissionTarget: z.number().min(0).max(1).optional(),
  /** The price of carbon dioxide removal ($ per kg of CO₂ removed), a path like the carbon price; missing = the sample ($100/t). */
  cdrPrice: CarbonPriceSchema.optional(),
});

// ---------- tracking ----------
/** Whether a string is `YYYY-MM-DD` and a day that exists (`2025-13-45` and `2025-02-30` are not). */
export function isRealIsoDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'תאריך בפורמט YYYY-MM-DD')
  .refine(isRealIsoDate, 'תאריך לא קיים בלוח השנה');

/** A task status: on track, at risk, delayed. */
export const ProjectStatusSchema = z.enum(['on-track', 'at-risk', 'delayed']);

/** A task milestone. */
export const MilestoneSchema = z.object({
  name: z.string(),
  date: isoDate,
  done: z.boolean(),
});

/**
 * A task in the energy-sources Gantt (historical name: project). Each task belongs to the row of the energy source
 * in channel; overlapping tasks of the same source get several lanes.
 */
export const ProjectSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    /** Refers to SupplySource.key */
    channel: z.string().min(1),
    owner: z.string(),
    /** Power (W). Optional: tasks (planning, tender…) without power. */
    power: z.number().nonnegative().optional(),
    plannedStart: isoDate,
    plannedEnd: isoDate,
    /** Progress (a fraction, 0..1). */
    progress: fraction,
    /** If set, it overrides the computed status. */
    status: ProjectStatusSchema.optional(),
    milestones: z.array(MilestoneSchema).max(50),
    notes: z.string().optional(),
  })
  .refine((p) => p.plannedEnd >= p.plannedStart, {
    message: 'תאריך הסיום חייב להיות אחרי תאריך ההתחלה',
    path: ['plannedEnd'],
  });

/** The task list, with one "as of" date for all of them. */
export const ProjectsDataSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** The "as of" date: the "today" line in the Gantt, and the date by which the status is computed. */
  asOf: isoDate,
  projects: z.array(ProjectSchema).max(500),
});

// ---------- trilemma and priority ----------
/** A score on a 0..10 scale on a trilemma axis. */
const AxisScore = z.number().min(0).max(10);
/** The energy trilemma scores of a supply channel: three axes on a 0..10 scale, and feasibility as a fraction. */
export const TrilemmaScoreSchema = z.object({
  /** Energy security: reliability, independence, resilience to disruptions. */
  security: AxisScore,
  /** Affordability: the cost to the consumer and the economy. */
  affordability: AxisScore,
  /** Environmental sustainability: emissions, land, impact on the environment. */
  sustainability: AxisScore,
  /** Feasibility in Israel (0..1): how practical the channel is within the planning horizon. */
  feasibility: fraction,
});

// ---------- the saved file envelope ----------
/** The file format version. An incompatible change requires a new version and a conversion in io/. */
export const SCHEMA_VERSION = 'energy-dashboard/v2' as const;

/** The envelope of a saved file: version, kind, save time, and the data itself. */
const scenarioFileSchema = <T extends z.ZodTypeAny>(kind: ScenarioKind, data: T) =>
  z.object({
    schema: z.literal(SCHEMA_VERSION),
    kind: z.literal(kind),
    savedAt: z.string(),
    data,
  });

/** The saved-file schemas by kind. */
export const DemandFileSchema = scenarioFileSchema('demand', DemandScenarioSchema);
export const SupplyFileSchema = scenarioFileSchema('supply', SupplyScenarioSchema);
export const ProjectsFileSchema = scenarioFileSchema('projects', ProjectsDataSchema);

// The types of all the data, derived from the schemas.
export type SectorDemand = z.infer<typeof SectorDemandSchema>;
export type SubSector = z.infer<typeof SubSectorSchema>;
export type EndUseSpec = z.infer<typeof EndUseSpecSchema>;
export type DemandSeriesPoint = z.infer<typeof DemandSeriesPointSchema>;
export type DemandScenario = z.infer<typeof DemandScenarioSchema>;
export type Measures = z.infer<typeof MeasuresSchema>;
export type DemandPreset = z.infer<typeof DemandPresetSchema>;
export type SupplyPreset = z.infer<typeof SupplyPresetSchema>;
export type CapacityPoint = z.infer<typeof CapacityPointSchema>;
export type SupplySource = z.infer<typeof SupplySourceSchema>;
export type SourceRule = z.infer<typeof SourceRuleSchema>;
export type SupplyScenario = z.infer<typeof SupplyScenarioSchema>;
export type CarbonPrice = z.infer<typeof CarbonPriceSchema>;
export type SystemOverrides = z.infer<typeof SystemOverridesSchema>;
export type Project = z.infer<typeof ProjectSchema>;
export type ProjectStatus = z.infer<typeof ProjectStatusSchema>;
export type ProjectsData = z.infer<typeof ProjectsDataSchema>;
export type TrilemmaScore = z.infer<typeof TrilemmaScoreSchema>;
export type ScenarioPlanParams = z.infer<typeof ScenarioPlanParamsSchema>;
/** The saved-file kinds. */
export type ScenarioKind = 'demand' | 'supply' | 'projects';
