/**
 * Zod schemas of what the optional server answers with. The client parses every response with them (a mismatch is an
 * `ApiError`, not a crash deep inside a chart), and the TypeScript types the app uses are `z.infer` of them.
 * Objects are not strict: a field the server adds later is ignored; a field the app reads and that is missing is an error.
 * Fields that older runs lack stay optional.
 */
import { z } from 'zod';
import { SupplyScenarioSchema } from '../schema';

/** The run modes. */
export const RunModeSchema = z.enum(['free', 'capped', 'follow']);
/** The state of a run. */
export const RunStatusSchema = z.enum(['queued', 'running', 'done', 'failed', 'cancelled']);

const num = z.number();
const nullableNum = z.number().nullable();

/** The server state. */
export const HealthSchema = z.object({
  status: z.literal('ok'),
  version: z.string(),
  osemosys: z.object({ model: z.string(), solver: z.string() }),
  stateMirror: z.boolean(),
  /** "off" (no mirror), "ok", or "failed" (the mirror is set up but its restore failed at start). */
  stateRestore: z.enum(['off', 'ok', 'failed']).optional(),
  tokenRequired: z.boolean(),
  maxActiveRuns: num,
});

/** The scenario saved on the server (without its content). */
export const ScenarioMetaSchema = z.object({
  id: z.string(),
  kind: z.enum(['demand', 'supply', 'projects']),
  name: z.string(),
  savedAt: z.string(),
  storedAt: z.string(),
});

/** An OSeMOSYS run (a summary from the list, or the full status of one run). */
export const RunSchema = z.object({
  id: z.string(),
  status: RunStatusSchema,
  createdAt: z.string(),
  startedAt: z.string().nullish(),
  finishedAt: z.string().nullish(),
  seconds: z.number().nullish(),
  error: z.string().nullish(),
  queuePosition: z.number().nullish(),
  /** What the model builder left out of the request (unknown sectors or sources). */
  warnings: z.array(z.string()).optional(),
  log: z.string().nullish(),
  runMode: RunModeSchema.nullish(),
  /** The name the user gave the run (none = shown by its date). */
  name: z.string().nullish(),
});

/** The result of a run, in the dashboard's terms and in SI units (W, J, kg, $). */
export const RunResultSchema = z.object({
  status: z.literal('optimal'),
  seconds: num,
  years: z.array(num),
  /** Installed power (W) per source and year. */
  capacity: z.array(z.object({ year: num, source: z.string(), power: num })),
  /** Electricity and hydrogen generation, and its fuel imports (J), per source and year. */
  production: z.array(z.object({ year: num, source: z.string(), electricity: num, hydrogen: num, fuelImport: num })),
  /** The final energy (J) each sector (demand commodity) consumes from each carrier, as the model chose. */
  endUse: z
    .array(z.object({ year: num, commodity: z.string(), carrier: z.enum(['electricity', 'fuels', 'gas']), energy: num }))
    .optional(),
  /** CO₂ emissions (kg) per year. */
  emissions: z.array(z.object({ year: num, co2: num })),
  /** CO₂ (kg) per source and year (a source key, `_finalUse…` for fuels burnt in final use, or `cdr` for carbon removal: negative). Missing in older runs. */
  emissionsBySource: z.array(z.object({ year: num, source: z.string(), co2: num })).optional(),
  /** Discounted cost ($) per year. */
  cost: z.array(z.object({ year: num, discountedCost: num })),
  /** The total discounted system cost ($), without the carbon charge. */
  objective: num,
  /** The discounted carbon charge ($; 0 without a carbon price). Missing in older runs. */
  carbonCharge: num.optional(),
  /**
   * The run's emissions target (only for a run with one): the base year's CO₂ (kg), the cap on the net emissions of each
   * year after the history years (kg) and the carbon price that gives the same result ($/kg per year, never above the
   * carbon-removal price; 0 = the target needs no price).
   */
  emissionTarget: z
    .object({
      target: num,
      baseCo2: num,
      path: z.array(z.object({ year: num, co2: num })),
      impliedPrice: z.array(z.object({ year: num, price: num })),
    })
    .optional(),
});

/** A chunk of the solver output from the requested offset; offset = the position to read next. */
/** The emissions key of the fuels burnt in final use (`FINAL_USE_KEY` in backend/energy_model/osemosys/solve.py); `_finalUse:<fuel>` splits it by fuel. */
export const FINAL_USE_KEY = '_finalUse';
/** The emissions key of carbon dioxide removal (`CDR_KEY` in solve.py); its values are negative. */
export const CDR_KEY = 'cdr';

export const RunLogSchema = z.object({ text: z.string(), offset: num, status: RunStatusSchema });

/** The range of a yearly parameter, in the model's units. */
export const SpanSchema = z.object({ min: num, max: num });

/** A technology in the model (supply = a supply source, endUse = final use, import = fuel import, blend = the Fuels carrier blend). */
export const RunTechnologySchema = z.object({
  id: z.string(),
  group: z.enum(['supply', 'endUse', 'import', 'blend', 'other']),
  label: z.string(),
  source: z.string().nullish(),
  sector: z.string().nullish(),
  carrier: z.enum(['electricity', 'fuels', 'gas']).nullish(),
  inputs: z.record(z.string(), num),
  outputs: z.array(z.string()),
  /** M$/GW = $/kW. */
  capex: nullableNum,
  /** $/kW per year. */
  opexFixed: nullableNum,
  /** M$/PJ = $/GJ. */
  opexVariable: nullableNum,
  operatingLife: nullableNum,
  capacityFactor: nullableNum,
  reserveCredit: nullableNum,
  /** GW in the base year. */
  residualCapacity: nullableNum,
  capacityMax: SpanSchema.nullable(),
  capacityMin: SpanSchema.nullable(),
  /** PJ per year. */
  activityMin: SpanSchema.nullable(),
  activityMax: SpanSchema.nullable(),
  firstBuildYear: nullableNum,
  /** The most new capacity per year (GW/yr), over the years building is open; absent in older runs. */
  buildMax: SpanSchema.nullish(),
  /** Mt CO₂ per PJ of activity. */
  emission: nullableNum,
});

/** The parameters the solver received for the run, in the model's units (PJ, GW, M$). */
export const RunParametersSchema = z.object({
  system: z.object({
    modelId: z.string(),
    runMode: RunModeSchema,
    region: z.string(),
    years: z.array(num),
    timeslices: z.record(z.string(), num),
    discountRate: num,
    reserveMargin: num,
    /** The carbon price ($/t CO₂) for each year in `years`. Missing in runs made before the price became a path. */
    carbonPrice: z.array(num).optional(),
    /** The single carbon price ($/t CO₂) of a run made before the price became a path. */
    emissionPenalty: num.optional(),
    /** The natural-gas limits of the run: BCM per year, and BCM over the model period (null / missing = no limit). */
    gasAnnualMax: nullableNum.optional(),
    gasTotalMax: nullableNum.optional(),
    /** The net CO₂ of the horizon year as a fraction of the base year's (null / missing = no target). */
    emissionTarget: nullableNum.optional(),
    /** The price of carbon removal ($/t CO₂) for each year in `years` (null / missing = the run has no target, so no removal). */
    cdrPrice: z.array(num).nullable().optional(),
    technologies: num,
    commodities: num,
  }),
  /** The useful demand (PJ) of each demand commodity, one value per year in system.years. */
  demand: z.array(z.object({ commodity: z.string(), sector: z.string().nullable(), label: z.string(), values: z.array(num) })),
  technologies: z.array(RunTechnologySchema),
  /** The import price ($/GJ) and start year of each fuel. */
  fuels: z.array(
    z.object({
      commodity: z.string(),
      source: z.string(),
      label: z.string(),
      /** $/GJ in the base year. */
      price: num,
      /** $/GJ in the horizon year, when the price changes linearly over the years. */
      priceEnd: z.number().nullish(),
      earliestYear: nullableNum,
    }),
  ),
});

/** The server's auto-adjust answer: the adjusted supply scenario and what was added / removed (W per source). */
export const AutoAdjustResultSchema = z.object({
  scenario: SupplyScenarioSchema,
  /** The power (W) added to each source in the last year of the period. */
  added: z.record(z.string(), num),
  /** The power (W) removed from each source in the last year of the period (when supply exceeded demand). */
  removed: z.record(z.string(), num),
  /** The scale-down factor at each anchor year (1 = no scale-down). */
  factors: z.array(z.object({ year: num, k: num })),
});

export type RunMode = z.infer<typeof RunModeSchema>;
export type RunStatus = z.infer<typeof RunStatusSchema>;
export type Health = z.infer<typeof HealthSchema>;
export type ScenarioMeta = z.infer<typeof ScenarioMetaSchema>;
export type Run = z.infer<typeof RunSchema>;
export type RunResult = z.infer<typeof RunResultSchema>;
export type RunLog = z.infer<typeof RunLogSchema>;
export type Span = z.infer<typeof SpanSchema>;
export type RunTechnology = z.infer<typeof RunTechnologySchema>;
export type RunParameters = z.infer<typeof RunParametersSchema>;
export type AutoAdjustResult = z.infer<typeof AutoAdjustResultSchema>;
