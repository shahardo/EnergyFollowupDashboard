/**
 * Zod schemas of the v1 format (TWh / GW / percentages), only to read old files and saved state and convert them to v2
 * (io/migrateV1.ts). Not used anywhere else.
 */
import { z } from 'zod';

// ---------- demand ----------
/**
 * A sub-sector (for example private transport): a share of the sector's base value in electricity and in non-electric demand, and its own growth
 * (if missing: the sector's). The sector total is the sum of its sub-sectors.
 */
export const SubSectorSchemaV1 = z.object({
  key: z.string().min(1),
  label: z.string(),
  /** The share of the sector's base electricity (0..1). */
  elecShare: z.number().min(0).max(1),
  /** The share of the sector's non-electric demand (0..1), constant over the years. */
  fuelShare: z.number().min(0).max(1),
  /** Annual growth (%) of the sub-sector's electricity. If missing: the sector's. */
  growthPct: z.number().optional(),
});

/** A demand sector: a base value, a growth rate and shape, annual efficiency and a load factor (for the energy–peak ratio). */
export const SectorDemandSchemaV1 = z.object({
  key: z.string().min(1),
  label: z.string(),
  baseTWh: z.number().nonnegative(),
  growthPct: z.number(),
  curve: z.enum(['linear', 'exp', 's']),
  sMidYear: z.number().int().optional(),
  efficiencyPct: z.number().min(0).max(100),
  loadFactor: z.number().gt(0).max(1),
  /** Non-electric demand (final energy). If missing, the sector is electric only. */
  nonElectric: z
    .object({
      /** Fuels (liquid, LPG) in the base year, TWh of final energy. */
      fuelsTWh: z.number().nonnegative(),
      /** Natural gas for direct use (not for electricity generation) in the base year, TWh. */
      gasTWh: z.number().nonnegative(),
      /** Annual growth (%) of non-electric demand, compounded. */
      growthPct: z.number(),
      /** TWh of fuel saved for every TWh of electricity added in the sector (electrification, for example an electric vehicle). */
      electrifyOffset: z.number().nonnegative().optional(),
    })
    .optional(),
  /** Sub-sectors (for example the five transport types). If present, the sector's electricity is their sum. */
  subSectors: z.array(SubSectorSchemaV1).optional(),
});

/** The maximum percentage of efficiency or saving. */
export const MEASURE_MAX_PCT = 40;

/** Demand reductions: the percentage reached at the horizon year. */
export const MeasuresSchemaV1 = z.object({
  /** Energy efficiency: the same service with less energy (appliances, buildings, engines). */
  efficiencyPct: z.number().min(0).max(MEASURE_MAX_PCT),
  /** Energy saving: lower consumption (behaviour, conservation). */
  savingPct: z.number().min(0).max(MEASURE_MAX_PCT),
});

/** The ready-made demand scenarios: low, medium, high. */
export const DemandPresetSchemaV1 = z.enum(['low', 'medium', 'high']);
/** The ready-made supply scenarios: reference (business as usual), declared policy, tested policy (net-zero emissions). */
export const SupplyPresetSchemaV1 = z.enum(['reference', 'declared', 'tested']);

/** A demand scenario: the year range, the sectors and the reductions. */
export const DemandScenarioSchemaV1 = z
  .object({
    id: z.string(),
    name: z.string(),
    /** The ready-made scenario the file belongs to. If missing, it is loaded into the active scenario. */
    preset: DemandPresetSchemaV1.optional(),
    baseYear: z.number().int(),
    horizonYear: z.number().int(),
    sectors: z.array(SectorDemandSchemaV1),
    /** Demand reductions: the percentage reached at the horizon year, built up gradually from the base year. If missing, no reduction. */
    measures: MeasuresSchemaV1.optional(),
  })
  .refine((s) => s.horizonYear > s.baseYear, {
    message: 'שנת האופק חייבת להיות אחרי שנת הבסיס',
  });

// ---------- scenario planning ----------
const Year = z.number().int().min(2000).max(2100);
/** A source that rises at a constant rate (GW per year) from a start year. */
const SlopeSchemaV1 = z.object({ start: Year, slopeGW: z.number().min(0) });
/** A source that enters in a rising arc (rampYears) and settles at a constant build rate (GW per year). */
const RampSchemaV1 = z.object({ start: Year, rateGW: z.number().min(0), rampYears: z.number().min(0) });
/** A fuel whose share of fuel demand rises linearly from the start year to sharePct at the horizon year. */
const ShareSchemaV1 = z.object({ start: Year, sharePct: z.number().min(0).max(100) });

/** The parameters of the scenario planning tab: the supply fill rules (electricity and fuels). */
export const ScenarioPlanParamsSchemaV1 = z.object({
  /** Solar: the power in the base year and a constant annual addition. */
  solar: z.object({ baseGW: z.number().min(0), slopeGW: z.number().min(0) }),
  /** Panels at 30% efficiency. */
  solar30: SlopeSchemaV1,
  /** Panels at 40% efficiency. */
  solar40: SlopeSchemaV1,
  /** Electricity import: stepGW in the start year, plus stepGW every stepYears, up to steps steps. */
  importElectricity: z.object({
    start: Year,
    stepGW: z.number().min(0),
    stepYears: z.number().int().min(1),
    steps: z.number().int().min(1),
  }),
  geothermal: RampSchemaV1,
  fusion: RampSchemaV1,
  cleanFuels: ShareSchemaV1,
  hydrogen: ShareSchemaV1,
});

// ---------- supply ----------
/** An anchor point of installed power: GW in a given year; between the points there is linear interpolation. */
export const CapacityPointSchemaV1 = z.object({
  year: z.number().int(),
  gw: z.number().nonnegative(),
});

/** A supply source: the power points, CF (for energy), capacity credit (for peak) and a retirement year. */
export const SupplySourceSchemaV1 = z.object({
  key: z.string().min(1),
  label: z.string(),
  enabled: z.boolean(),
  renewable: z.boolean(),
  capacityGW: z.array(CapacityPointSchemaV1).min(1),
  capacityFactor: z.number().min(0).max(1),
  capacityCredit: z.number().min(0).max(1),
  retireYear: z.number().int().optional(),
  /** A total power cap (GW) that the auto-fill will not exceed. If not set, there is no cap. */
  maxGW: z.number().nonnegative().optional(),
});

/** A supply scenario: the sources and the auto-fill order (fillPriority, source keys). */
export const SupplyScenarioSchemaV1 = z.object({
  id: z.string(),
  name: z.string(),
  /** The ready-made scenario the file belongs to. If missing, it is loaded into the active scenario. */
  preset: SupplyPresetSchemaV1.optional(),
  /** The demand scenario the supply was fitted to. Together with preset it decides the scenario's place. If missing: the selected demand. */
  demandPreset: DemandPresetSchemaV1.optional(),
  /** The id of the demand scenario the supply was built for (for a mismatch warning). */
  demandScenarioRef: z.string().optional(),
  sources: z.array(SupplySourceSchemaV1),
  fillPriority: z.array(z.string()),
  /** The fill rules of the scenario planning tab (slopes, start years, the fuel mix). If missing: the ready-made scenario's. */
  planParams: ScenarioPlanParamsSchemaV1.optional(),
});

// ---------- tracking ----------
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'תאריך בפורמט YYYY-MM-DD');

/** A task status: on track, at risk, delayed. */
export const ProjectStatusSchemaV1 = z.enum(['on-track', 'at-risk', 'delayed']);

/** A task milestone. */
export const MilestoneSchemaV1 = z.object({
  name: z.string(),
  date: isoDate,
  done: z.boolean(),
});

/**
 * A task in the energy-sources Gantt (historical name: project). Each task belongs to the row of the energy source
 * in channel; overlapping tasks of the same source get several lanes.
 */
export const ProjectSchemaV1 = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    /** Refers to SupplySource.key */
    channel: z.string().min(1),
    owner: z.string(),
    /** Power (MW). Optional: tasks (planning, tender…) without power. */
    mw: z.number().nonnegative().optional(),
    plannedStart: isoDate,
    plannedEnd: isoDate,
    progressPct: z.number().min(0).max(100),
    /** If set, it overrides the computed status. */
    status: ProjectStatusSchemaV1.optional(),
    milestones: z.array(MilestoneSchemaV1),
    notes: z.string().optional(),
  })
  .refine((p) => p.plannedEnd >= p.plannedStart, {
    message: 'תאריך הסיום חייב להיות אחרי תאריך ההתחלה',
    path: ['plannedEnd'],
  });

/** The task list, with one "as of" date for all of them. */
export const ProjectsDataSchemaV1 = z.object({
  id: z.string(),
  name: z.string(),
  /** The "as of" date: the "today" line in the Gantt, and the date by which the status is computed. */
  asOf: isoDate,
  projects: z.array(ProjectSchemaV1),
});

// ---------- trilemma and priority ----------
/** A score on a 0..10 scale on a trilemma axis. */
const AxisScore = z.number().min(0).max(10);
/** The energy trilemma scores of a supply channel: three axes on a 0..10 scale, and feasibility in percent. */
export const TrilemmaScoreSchemaV1 = z.object({
  /** Energy security: reliability, independence, resilience to disruptions. */
  security: AxisScore,
  /** Affordability: the cost to the consumer and the economy. */
  affordability: AxisScore,
  /** Environmental sustainability: emissions, land, impact on the environment. */
  sustainability: AxisScore,
  /** Feasibility in Israel (0..100): how practical the channel is within the planning horizon. */
  feasibilityPct: z.number().min(0).max(100),
});

// ---------- the saved file envelope ----------
/** The file format version. An incompatible change requires a new version and a conversion in io/scenarioFiles.ts. */
export const SCHEMA_VERSION_V1 = 'energy-dashboard/v1' as const;

/** The envelope of a saved file: version, kind, save time, and the data itself. */
const scenarioFileSchema = <T extends z.ZodTypeAny>(kind: 'demand' | 'supply' | 'projects', data: T) =>
  z.object({
    schema: z.literal(SCHEMA_VERSION_V1),
    kind: z.literal(kind),
    savedAt: z.string(),
    data,
  });

/** The saved-file schemas by kind. */
export const DemandFileSchemaV1 = scenarioFileSchema('demand', DemandScenarioSchemaV1);
export const SupplyFileSchemaV1 = scenarioFileSchema('supply', SupplyScenarioSchemaV1);
export const ProjectsFileSchemaV1 = scenarioFileSchema('projects', ProjectsDataSchemaV1);

// The v1 types.
export type DemandScenarioV1 = z.infer<typeof DemandScenarioSchemaV1>;
export type SupplyScenarioV1 = z.infer<typeof SupplyScenarioSchemaV1>;
export type SupplySourceV1 = z.infer<typeof SupplySourceSchemaV1>;
export type ProjectsDataV1 = z.infer<typeof ProjectsDataSchemaV1>;
export type ScenarioPlanParamsV1 = z.infer<typeof ScenarioPlanParamsSchemaV1>;
export type TrilemmaScoreV1 = z.infer<typeof TrilemmaScoreSchemaV1>;
