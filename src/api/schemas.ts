/**
 * Zod schemas of what the optional server answers with. The client parses every response with them (a mismatch is an
 * `ApiError`, not a crash deep inside a chart), and the TypeScript types the app uses are `z.infer` of them.
 * Objects are not strict: a field the server adds later is ignored; a field the app reads and that is missing is an error.
 * Fields that older runs lack stay optional.
 */
import { z } from 'zod';
import { SupplyScenarioSchema } from '../schema';

/** מצבי ההרצה. */
export const RunModeSchema = z.enum(['free', 'capped', 'follow']);
/** מצב של הרצה. */
export const RunStatusSchema = z.enum(['queued', 'running', 'done', 'failed', 'cancelled']);

const num = z.number();
const nullableNum = z.number().nullable();

/** מצב השרת. */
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

/** התרחיש השמור בשרת (בלי התוכן). */
export const ScenarioMetaSchema = z.object({
  id: z.string(),
  kind: z.enum(['demand', 'supply', 'projects']),
  name: z.string(),
  savedAt: z.string(),
  storedAt: z.string(),
});

/** הרצת OSeMOSYS (a summary from the list, or the full status of one run). */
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

/** התוצאה של הרצה, במונחי הדשבורד וביחידות SI (W, J, kg, $). */
export const RunResultSchema = z.object({
  status: z.literal('optimal'),
  seconds: num,
  years: z.array(num),
  /** הספק מותקן (W) לכל מקור ושנה. */
  capacity: z.array(z.object({ year: num, source: z.string(), power: num })),
  /** ייצור חשמל ומימן, ויבוא הדלקים שלו (J), לכל מקור ושנה. */
  production: z.array(z.object({ year: num, source: z.string(), electricity: num, hydrogen: num, fuelImport: num })),
  /** האנרגיה הסופית (J) שכל מגזר (סחורת ביקוש) צורך מכל נשא, כפי שהמודל בחר. */
  endUse: z
    .array(z.object({ year: num, commodity: z.string(), carrier: z.enum(['electricity', 'fuels', 'gas']), energy: num }))
    .optional(),
  /** פליטות CO₂ (kg) בכל שנה. */
  emissions: z.array(z.object({ year: num, co2: num })),
  /** CO₂ (kg) per source and year (a source key, or `_finalUse…` for fuels burnt in final use). Missing in older runs. */
  emissionsBySource: z.array(z.object({ year: num, source: z.string(), co2: num })).optional(),
  /** עלות מהוונת ($) בכל שנה. */
  cost: z.array(z.object({ year: num, discountedCost: num })),
  /** The total discounted system cost ($), without the carbon charge. */
  objective: num,
  /** The discounted carbon charge ($; 0 without a carbon price). Missing in older runs. */
  carbonCharge: num.optional(),
});

/** קטע מהפלט של הפותר, מהמיקום שהתבקש; offset = המיקום לקריאה הבאה. */
/** The emissions key of the fuels burnt in final use (`FINAL_USE_KEY` in backend/energy_model/osemosys/solve.py); `_finalUse:<fuel>` splits it by fuel. */
export const FINAL_USE_KEY = '_finalUse';

export const RunLogSchema = z.object({ text: z.string(), offset: num, status: RunStatusSchema });

/** טווח של פרמטר שנתי ביחידות המודל. */
export const SpanSchema = z.object({ min: num, max: num });

/** טכנולוגיה במודל (supply = מקור היצע, endUse = שימוש סופי, import = יבוא דלק, blend = תערובת הנשא Fuels). */
export const RunTechnologySchema = z.object({
  id: z.string(),
  group: z.enum(['supply', 'endUse', 'import', 'blend', 'other']),
  label: z.string(),
  source: z.string().nullish(),
  sector: z.string().nullish(),
  carrier: z.enum(['electricity', 'fuels', 'gas']).nullish(),
  inputs: z.record(num),
  outputs: z.array(z.string()),
  /** M$/GW = $/kW. */
  capex: nullableNum,
  /** $/kW לשנה. */
  opexFixed: nullableNum,
  /** M$/PJ = $/GJ. */
  opexVariable: nullableNum,
  operatingLife: nullableNum,
  capacityFactor: nullableNum,
  reserveCredit: nullableNum,
  /** GW בשנת הבסיס. */
  residualCapacity: nullableNum,
  capacityMax: SpanSchema.nullable(),
  capacityMin: SpanSchema.nullable(),
  /** PJ לשנה. */
  activityMin: SpanSchema.nullable(),
  activityMax: SpanSchema.nullable(),
  firstBuildYear: nullableNum,
  /** The most new capacity per year (GW/yr), over the years building is open; absent in older runs. */
  buildMax: SpanSchema.nullish(),
  /** Mt CO₂ ל-PJ פעילות. */
  emission: nullableNum,
});

/** הפרמטרים שהפותר קיבל בהרצה, ביחידות המודל (PJ, GW, M$). */
export const RunParametersSchema = z.object({
  system: z.object({
    modelId: z.string(),
    runMode: RunModeSchema,
    region: z.string(),
    years: z.array(num),
    timeslices: z.record(num),
    discountRate: num,
    reserveMargin: num,
    /** The carbon price ($/t CO₂) for each year in `years`. Missing in runs made before the price became a path. */
    carbonPrice: z.array(num).optional(),
    /** The single carbon price ($/t CO₂) of a run made before the price became a path. */
    emissionPenalty: num.optional(),
    technologies: num,
    commodities: num,
  }),
  /** הביקוש השימושי (PJ) של כל סחורת ביקוש, ערך לכל שנה ב-system.years. */
  demand: z.array(z.object({ commodity: z.string(), sector: z.string().nullable(), label: z.string(), values: z.array(num) })),
  technologies: z.array(RunTechnologySchema),
  /** מחיר היבוא ($/GJ) ושנת ההתחלה של כל דלק. */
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
  /** ההספק (W) שנוסף לכל מקור בשנה האחרונה של התקופה. */
  added: z.record(num),
  /** ההספק (W) שהורד מכל מקור בשנה האחרונה של התקופה (כשההיצע עלה על הביקוש). */
  removed: z.record(num),
  /** מקדם ההקטנה בכל שנת עוגן (1 = בלי הקטנה). */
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
