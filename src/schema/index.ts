/**
 * סכמות Zod של כל הנתונים: המקור היחיד של הטיפוסים (z.infer), ובדיקת קבצים שנפתחים
 * ומצב שנשמר ב-localStorage.
 *
 * יחידות (פורמט v2): הכול ב-SI בסיסי, אנרגיה ב-J, הספק ב-W, CO₂ ב-kg, כסף ב-$, וחלקים, צמיחה, התייעלות
 * ויישימות כשברים (0.02 ולא 2%). ההמרה ליחידות תצוגה ב-model/units.ts. קבצים מפורמט v1 (TWh / GW / %)
 * מומרים בטעינה (io/migrateV1.ts).
 */
import { z } from 'zod';

const fraction = z.number().min(0).max(1);
/** A yearly growth rate (fraction per year): above -100% and at most +100% (a larger one overflows `(1 + g)^t`). */
const growthRate = z.number().gt(-1).lte(1);
/** A calendar year the model can work with. Bounds every year field, so no request can ask for a billion-year loop. */
export const Year = z.number().int().min(2000).max(2100);
/** A rule's start year: 0 is allowed (a `residual` rule has no start year of its own). */
const RuleYear = z.number().int().min(0).max(2100);

// ---------- ביקוש ----------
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
  .refine((pts) => pts.every((pt, i) => i === 0 || pt.year >= pts[i - 1].year), 'series must be sorted by year');

/**
 * תת-מגזר (למשל תחבורה פרטית): חלק מערך הבסיס של המגזר בחשמל ובביקוש שאינו חשמל, וצמיחה משלו
 * (אם חסרה: של המגזר). סך המגזר הוא סכום תתי-המגזרים.
 */
export const SubSectorSchema = z.object({
  key: z.string().min(1),
  label: z.string(),
  /** החלק מחשמל הבסיס של המגזר (0..1). */
  elecShare: fraction,
  /** החלק מהביקוש שאינו חשמל של המגזר (0..1), קבוע לאורך השנים. */
  fuelShare: fraction,
  /** צמיחה שנתית (שבר לשנה) של החשמל בתת-המגזר. אם חסר: של המגזר. */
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

/** מגזר ביקוש: ערך בסיס, קצב וצורת צמיחה, התייעלות שנתית ו-load factor (ליחס אנרגיה–שיא). */
export const SectorDemandSchema = z.object({
  key: z.string().min(1),
  label: z.string(),
  /** ביקוש החשמל בשנת הבסיס (J). */
  baseEnergy: z.number().nonnegative(),
  /** צמיחה שנתית (שבר לשנה). */
  growthRate: growthRate,
  curve: z.enum(['linear', 'exp', 's']),
  sMidYear: Year.optional(),
  /** התייעלות שנתית של המגזר (שבר לשנה). */
  efficiencyRate: fraction,
  /** load factor: אנרגיה ממוצעת חלקי שיא (0..1]. */
  loadFactor: z.number().gt(0).max(1),
  /** ביקוש שאינו חשמל (אנרגיה סופית). אם חסר, המגזר חשמלי בלבד. */
  nonElectric: z
    .object({
      /** דלקים (נוזליים, גפ"מ) בשנת הבסיס (J, אנרגיה סופית). */
      fuels: z.number().nonnegative(),
      /** גז טבעי בשימוש ישיר (לא לייצור חשמל) בשנת הבסיס (J). */
      gas: z.number().nonnegative(),
      /** צמיחה שנתית (שבר לשנה), ריבית דריבית. */
      growthRate: growthRate,
      /** J דלק שנחסכים על כל J חשמל שנוסף במגזר (חשמול, למשל רכב חשמלי). */
      electrifyOffset: z.number().nonnegative().optional(),
    })
    .optional(),
  /** תתי-מגזרים (למשל חמשת סוגי התחבורה). אם יש, החשמל של המגזר הוא סכומם. */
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

/** השבר המרבי של התייעלות או חיסכון. */
export const MEASURE_MAX = 0.4;

/** הפחתות הביקוש: השבר שמושג בשנת האופק. */
export const MeasuresSchema = z.object({
  /** התייעלות אנרגטית: אותו שירות באנרגיה פחותה (מכשירים, מבנים, מנועים). */
  efficiency: z.number().min(0).max(MEASURE_MAX),
  /** חיסכון באנרגיה: צריכה פחותה (התנהגות, שימור). */
  saving: z.number().min(0).max(MEASURE_MAX),
});

/** תרחישי הביקוש המוכנים: נמוך, בינוני, גבוה. */
export const DemandPresetSchema = z.enum(['low', 'medium', 'high']);
/** תרחישי ההיצע המוכנים: ייחוס (המשך עסקים כרגיל), מדיניות מוצהרת, מדיניות נבחנת (אפס פליטות נטו). */
export const SupplyPresetSchema = z.enum(['reference', 'declared', 'tested']);

/** תרחיש ביקוש: טווח השנים, המגזרים וההפחתות. */
export const DemandScenarioSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    /** התרחיש המוכן שהקובץ שייך אליו. אם חסר, נטען לתרחיש הפעיל. */
    preset: DemandPresetSchema.optional(),
    baseYear: Year,
    horizonYear: Year,
    sectors: z.array(SectorDemandSchema).max(100),
    /** הפחתות ביקוש: השבר שמושג בשנת האופק, ונבנה בהדרגה משנת הבסיס. אם חסר, אין הפחתה. */
    measures: MeasuresSchema.optional(),
  })
  .refine((s) => s.horizonYear > s.baseYear, {
    message: 'שנת האופק חייבת להיות אחרי שנת הבסיס',
  });

// ---------- תכנון תרחישים ----------
/** מקור שעולה בקצב קבוע (W בשנה) משנת התחלה. */
const SlopeSchema = z.object({ start: Year, slope: z.number().min(0) });
/** מקור שנכנס בקשת עולה (rampYears) ומתייצב על קצב בנייה קבוע (W בשנה). */
const RampSchema = z.object({ start: Year, rate: z.number().min(0), rampYears: z.number().min(0) });
/** דלק שחלקו מביקוש הדלקים עולה לינארית משנת ההתחלה ועד share בשנת האופק. */
const ShareSchema = z.object({ start: Year, share: fraction });

/** הפרמטרים של טאב תכנון התרחישים: כללי מילוי האספקה (חשמל ודלקים). */
export const ScenarioPlanParamsSchema = z.object({
  /** סולארי: ההספק בשנת הבסיס (W) ותוספת שנתית קבועה (W בשנה). */
  solar: z.object({ base: z.number().min(0), slope: z.number().min(0) }),
  /** Rooftop PV: addition from the start year (W per year). (Was the "30% panels" group, `solar30`.) */
  solarRooftop: SlopeSchema,
  /** Agro-PV: addition from the start year (W per year). (Was the "40% panels" group, `solar40`.) */
  solarAgro: SlopeSchema,
  /** יבוא חשמל: step (W) בשנת ההתחלה, ועוד step כל stepYears, עד steps מדרגות. */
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

// ---------- היצע ----------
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

/** נקודת עוגן של הספק מותקן (W) בשנה מסוימת; בין הנקודות יש אינטרפולציה לינארית. */
export const CapacityPointSchema = z.object({
  year: Year,
  power: z.number().nonnegative(),
});

/**
 * מקור אספקה: נקודות ההספק, CF (לאנרגיה), capacity credit (לשיא) ושנת הוצאה משימוש, ובנוסף הנתונים
 * הכלכליים והטכניים שמודל OSeMOSYS צריך (אופציונליים; בתרחישים המוכנים יש לכולם ערכי דוגמה).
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
  /** תקרת הספק כוללת (W) שההשלמה האוטומטית לא תעבור. אם לא מוגדר, אין תקרה. */
  maxPower: z.number().nonnegative().optional(),
  /** עלות הון ($ ל-W הספק). */
  capitalCost: z.number().nonnegative().optional(),
  /** עלות תפעול קבועה ($ ל-W בשנה). */
  fixedCost: z.number().nonnegative().optional(),
  /** עלות תפעול משתנה ($ ל-J תפוקה; בלי מחיר הדלק, שמגיע ממקור הדלק). */
  variableCost: z.number().nonnegative().optional(),
  /** אורך חיים (שנים). */
  operatingLife: z.number().int().positive().optional(),
  /** נצילות: תפוקה חלקי אנרגיית הדלק (רק כשיש inputFuel; גם אנרגיה ראשונית בתצוגת שעט"ן). */
  efficiency: z.number().gt(0).optional(),
  /** הדלק שהמקור צורך (סחורה במודל, למשל NaturalGas). אם חסר: אין דלק (שמש, רוח, יבוא חשמל). */
  inputFuel: z.string().optional(),
  /** פליטות מחזור חיים (kg CO₂eq ל-J תפוקה). */
  emissionFactor: z.number().optional(),
  /** The first year new capacity can be built (the OSeMOSYS model, and the optimistic start in the priority tab). */
  earliestYear: Year.optional(),
  /**
   * The realistic first year of new build (the priority tab slides the start from `earliestYear` to this one as the
   * feasibility weight grows). Missing = same as `earliestYear`. Not used by the OSeMOSYS model.
   */
  realisticYear: Year.optional(),
  /** צורת הזמינות לאורך היום והעונה: שם פרופיל מ-energySystem.json (ברירת מחדל: קבוע). */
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

/** תרחיש היצע: המקורות וסדר ההשלמה האוטומטית (fillPriority, מפתחות מקורות). */
export const SupplyScenarioSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** התרחיש המוכן שהקובץ שייך אליו. אם חסר, נטען לתרחיש הפעיל. */
  preset: SupplyPresetSchema.optional(),
  /** תרחיש הביקוש שההיצע הותאם לו. יחד עם preset הוא קובע את המקום של התרחיש. אם חסר: הביקוש הנבחר. */
  demandPreset: DemandPresetSchema.optional(),
  /** מזהה תרחיש הביקוש שההיצע נבנה עבורו (לאזהרת אי-התאמה). */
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
  .refine((p) => p.points.every((pt, i) => i === 0 || pt.year > p.points[i - 1].year), 'points must be sorted by year');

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
});

// ---------- מעקב ----------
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

/** סטטוס משימה: בזמן, בסיכון, מתעכב. */
export const ProjectStatusSchema = z.enum(['on-track', 'at-risk', 'delayed']);

/** אבן דרך של משימה. */
export const MilestoneSchema = z.object({
  name: z.string(),
  date: isoDate,
  done: z.boolean(),
});

/**
 * משימה בגאנט מקורות האנרגיה (שם היסטורי: פרויקט). כל משימה שייכת לשורה של מקור האנרגיה
 * שב-channel; משימות חופפות באותו מקור מקבלות כמה נתיבים.
 */
export const ProjectSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    /** מפנה ל-SupplySource.key */
    channel: z.string().min(1),
    owner: z.string(),
    /** הספק (W). אופציונלי: משימות (תכנון, מכרז…) בלי הספק. */
    power: z.number().nonnegative().optional(),
    plannedStart: isoDate,
    plannedEnd: isoDate,
    /** ההתקדמות (שבר, 0..1). */
    progress: fraction,
    /** אם מוגדר, גובר על הסטטוס המחושב. */
    status: ProjectStatusSchema.optional(),
    milestones: z.array(MilestoneSchema).max(50),
    notes: z.string().optional(),
  })
  .refine((p) => p.plannedEnd >= p.plannedStart, {
    message: 'תאריך הסיום חייב להיות אחרי תאריך ההתחלה',
    path: ['plannedEnd'],
  });

/** רשימת המשימות, עם תאריך "נכון ל-" אחד לכולן. */
export const ProjectsDataSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** תאריך "נכון ל-": קו ה"היום" בגאנט, והתאריך שלפיו מחושב הסטטוס. */
  asOf: isoDate,
  projects: z.array(ProjectSchema).max(500),
});

// ---------- טרילמה ותעדוף ----------
/** ציון בסולם 0..10 בציר טרילמה. */
const AxisScore = z.number().min(0).max(10);
/** ציוני טרילמת האנרגיה של ערוץ אספקה: שלושה צירים בסולם 0..10, ויישימות כשבר. */
export const TrilemmaScoreSchema = z.object({
  /** ביטחון אנרגטי: אמינות, עצמאות, עמידות לשיבושים. */
  security: AxisScore,
  /** נגישות כלכלית: עלות לצרכן ולמשק. */
  affordability: AxisScore,
  /** קיימות סביבתית: פליטות, קרקע, השפעה על הסביבה. */
  sustainability: AxisScore,
  /** יישימות בישראל (0..1): עד כמה הערוץ מעשי בטווח התכנון. */
  feasibility: fraction,
});

// ---------- מעטפת הקובץ השמור ----------
/** גרסת פורמט הקובץ. שינוי לא תואם מחייב גרסה חדשה והמרה ב-io/. */
export const SCHEMA_VERSION = 'energy-dashboard/v2' as const;

/** המעטפת של קובץ שמור: גרסה, סוג, זמן שמירה, והנתונים עצמם. */
const scenarioFileSchema = <T extends z.ZodTypeAny>(kind: ScenarioKind, data: T) =>
  z.object({
    schema: z.literal(SCHEMA_VERSION),
    kind: z.literal(kind),
    savedAt: z.string(),
    data,
  });

/** סכמות הקבצים השמורים לפי סוג. */
export const DemandFileSchema = scenarioFileSchema('demand', DemandScenarioSchema);
export const SupplyFileSchema = scenarioFileSchema('supply', SupplyScenarioSchema);
export const ProjectsFileSchema = scenarioFileSchema('projects', ProjectsDataSchema);

// הטיפוסים של כל הנתונים, נגזרים מהסכמות.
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
/** סוגי הקבצים השמורים. */
export type ScenarioKind = 'demand' | 'supply' | 'projects';
