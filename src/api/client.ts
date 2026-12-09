/**
 * הלקוח של שרת ה-Python (backend/api). השרת אופציונלי: כשהוא לא זמין (GitHub Pages, ה-Artifact) הדשבורד
 * עובד כולו בדפדפן, וטאב האופטימיזציה מוסתר. הכתובת: VITE_API_URL אם הוגדרה בבנייה, אחרת אותו מקור (כשהאתר
 * מוגש מהשרת, למשל ב-Google Cloud Run).
 */
import type { DemandScenario, SupplyScenario, SystemOverrides } from '../schema';
import type { AutoAdjustResult } from '../model/autofill';

/** הכתובת של השרת (ריקה = אותו מקור). */
export const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';

/** מצב השרת. */
export interface Health {
  status: 'ok';
  version: string;
  osemosys: { model: string; solver: string };
  stateMirror: boolean;
  tokenRequired: boolean;
  maxActiveRuns: number;
}

/** התרחיש השמור בשרת (בלי התוכן). */
export interface ScenarioMeta {
  id: string;
  kind: 'demand' | 'supply' | 'projects';
  name: string;
  savedAt: string;
  storedAt: string;
}

/** מצבי ההרצה. */
export type RunMode = 'free' | 'capped' | 'follow';
/** מצב של הרצה. */
export type RunStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

/** The longest run name the server keeps (`RUN_NAME_MAX` in backend/api/store.py). */
export const RUN_NAME_MAX = 80;

/** הרצת OSeMOSYS. */
export interface Run {
  id: string;
  status: RunStatus;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  seconds?: number;
  error?: string;
  queuePosition?: number | null;
  log?: string;
  runMode?: RunMode;
  /** The name the user gave the run (none = shown by its date). */
  name?: string;
}

/** התוצאה של הרצה, במונחי הדשבורד וביחידות SI (W, J, kg, $). */
export interface RunResult {
  status: 'optimal';
  seconds: number;
  years: number[];
  /** הספק מותקן (W) לכל מקור ושנה. */
  capacity: { year: number; source: string; power: number }[];
  /** ייצור חשמל ומימן, ויבוא הדלקים שלו (J), לכל מקור ושנה. */
  production: { year: number; source: string; electricity: number; hydrogen: number; fuelImport: number }[];
  /** האנרגיה הסופית (J) שכל מגזר (סחורת ביקוש) צורך מכל נשא, כפי שהמודל בחר. */
  endUse?: { year: number; commodity: string; carrier: 'electricity' | 'fuels' | 'gas'; energy: number }[];
  /** פליטות CO₂ (kg) בכל שנה. */
  emissions: { year: number; co2: number }[];
  /**
   * CO₂ (kg) per source and year (a source key, or `_finalUse` for fuels burnt in final use); they add up to
   * `emissions`. Missing in runs made before it was added.
   */
  emissionsBySource?: { year: number; source: string; co2: number }[];
  /** עלות מהוונת ($) בכל שנה. */
  cost: { year: number; discountedCost: number }[];
  /** The total discounted system cost ($), without the carbon charge. */
  objective: number;
  /** The discounted carbon charge ($; 0 without a carbon price). Missing in runs made before it was added. */
  carbonCharge?: number;
}

/** קטע מהפלט של הפותר, מהמיקום שהתבקש; offset = המיקום לקריאה הבאה. */
export interface RunLog {
  text: string;
  offset: number;
  status: RunStatus;
}

/** טווח של פרמטר שנתי ביחידות המודל. */
export interface Span {
  min: number;
  max: number;
}

/** טכנולוגיה במודל (supply = מקור היצע, endUse = שימוש סופי, import = יבוא דלק, blend = תערובת הנשא Fuels). */
export interface RunTechnology {
  id: string;
  group: 'supply' | 'endUse' | 'import' | 'blend' | 'other';
  label: string;
  source?: string;
  sector?: string | null;
  carrier?: 'electricity' | 'fuels' | 'gas' | null;
  inputs: Record<string, number>;
  outputs: string[];
  /** M$/GW = $/kW. */
  capex: number | null;
  /** $/kW לשנה. */
  opexFixed: number | null;
  /** M$/PJ = $/GJ. */
  opexVariable: number | null;
  operatingLife: number | null;
  capacityFactor: number | null;
  reserveCredit: number | null;
  /** GW בשנת הבסיס. */
  residualCapacity: number | null;
  capacityMax: Span | null;
  capacityMin: Span | null;
  /** PJ לשנה. */
  activityMin: Span | null;
  activityMax: Span | null;
  firstBuildYear: number | null;
  /** The most new capacity per year (GW/yr), over the years building is open; absent in runs made before it. */
  buildMax?: Span | null;
  /** Mt CO₂ ל-PJ פעילות. */
  emission: number | null;
}

/** הפרמטרים שהפותר קיבל בהרצה, ביחידות המודל (PJ, GW, M$). */
export interface RunParameters {
  system: {
    modelId: string;
    runMode: RunMode;
    region: string;
    years: number[];
    timeslices: Record<string, number>;
    discountRate: number;
    reserveMargin: number;
    /** The carbon price ($/t CO₂) for each year in `years`. Missing in runs made before the price became a path. */
    carbonPrice?: number[];
    /** The single carbon price ($/t CO₂) of a run made before the price became a path. */
    emissionPenalty?: number;
    technologies: number;
    commodities: number;
  };
  /** הביקוש השימושי (PJ) של כל סחורת ביקוש, ערך לכל שנה ב-system.years. */
  demand: { commodity: string; sector: string | null; label: string; values: number[] }[];
  technologies: RunTechnology[];
  /** מחיר היבוא ($/GJ) ושנת ההתחלה של כל דלק. */
  fuels: {
    commodity: string;
    source: string;
    label: string;
    /** $/GJ in the base year. */
    price: number;
    /** $/GJ in the horizon year, when the price changes linearly over the years. */
    priceEnd?: number | null;
    earliestYear: number | null;
  }[];
}

/** שגיאת שרת, עם הקוד שלה. */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** זמן ההמתנה לבדיקת השרת, וכמה ניסיונות (שרת שישן מתעורר לאט). */
const HEALTH_TIMEOUT_MS = 25_000;
const HEALTH_ATTEMPTS = 2;
/** זמן ההמתנה לשליחת הרצה: ארוך מהגבלת הזמן של הפותר בשרת (30 דקות). */
const SUBMIT_TIMEOUT_MS = 35 * 60_000;

let token: string | null = null;
/** טוקן ההרצה (כשהשרת דורש אותו לכתיבה). */
export const setApiToken = (t: string | null) => {
  token = t;
};

/** Options of a read call: a signal the caller aborts (a newer request, unmount). */
export interface CallOptions {
  signal?: AbortSignal;
}

/** Whether an error is a request the caller aborted on purpose (to be ignored, not shown). */
export const isAbortError = (e: unknown): boolean => e instanceof DOMException && e.name === 'AbortError';

async function call<T>(path: string, init: RequestInit = {}, timeoutMs = 30_000, signal?: AbortSignal): Promise<T> {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  const onAbort = () => ctrl.abort();
  if (signal?.aborted) ctrl.abort();
  else signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { 'X-Run-Token': token } : {}),
        ...init.headers,
      },
    });
    const text = await res.text();
    const body = text ? JSON.parse(text) : null;
    if (!res.ok) throw new ApiError(res.status, typeof body?.detail === 'string' ? body.detail : res.statusText);
    return body as T;
  } catch (e) {
    // A timeout is an error the user should see; an abort by the caller is not (it keeps its AbortError).
    if (timedOut && isAbortError(e)) throw new ApiError(0, 'timeout');
    throw e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

const post = <T>(path: string, body: unknown, timeoutMs?: number, signal?: AbortSignal) =>
  call<T>(path, { method: 'POST', body: JSON.stringify(body) }, timeoutMs, signal);

/** הפעולות של השרת. */
export const api = {
  /**
   * האם השרת חי (null אם לא זמין או שזה לא השרת שלנו). זמן ארוך וניסיון נוסף: שרת שישן (Cloud Run) מתעורר
   * תוך כמה עשרות שניות; בלי שרת (GitHub Pages) התשובה 404 מגיעה מיד ואין המתנה.
   */
  health: async (): Promise<Health | null> => {
    for (let attempt = 0; attempt < HEALTH_ATTEMPTS; attempt++) {
      try {
        const h = await call<Health>('/api/health', {}, HEALTH_TIMEOUT_MS);
        return h?.status === 'ok' ? h : null;
      } catch (e) {
        if (e instanceof ApiError) return null; // השרת ענה, ואין כאן API
      }
    }
    return null;
  },
  /** התאמה אוטומטית בשרת (אותה תוצאה כמו autoAdjust בדפדפן). */
  autoAdjust: (demand: DemandScenario, supply: SupplyScenario) =>
    post<AutoAdjustResult>('/api/auto-adjust', { demand, supply }),
  listScenarios: () => call<ScenarioMeta[]>('/api/scenarios'),
  getScenario: (id: string) => call<unknown>(`/api/scenarios/${encodeURIComponent(id)}`),
  saveScenario: (file: unknown) => post<ScenarioMeta>('/api/scenarios', file),
  deleteScenario: (id: string) => call<unknown>(`/api/scenarios/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** שליחת הרצה; בשרת עם RUN_IN_REQUEST התשובה מגיעה רק כשההרצה הסתיימה. */
  submitRun: (req: {
    demand: DemandScenario;
    supply: SupplyScenario;
    runMode: RunMode;
    system?: SystemOverrides;
    /** The run's display name (optional). */
    name?: string;
  }, o: CallOptions = {}) => post<Run>('/api/osemosys/runs', req, SUBMIT_TIMEOUT_MS, o.signal),
  /** The latest runs, newest first (the server's default is 20; up to 500). */
  listRuns: (limit?: number, o: CallOptions = {}) =>
    call<Run[]>(`/api/osemosys/runs${limit ? `?limit=${limit}` : ''}`, {}, undefined, o.signal),
  getRun: (id: string, o: CallOptions = {}) =>
    call<Run>(`/api/osemosys/runs/${encodeURIComponent(id)}`, {}, undefined, o.signal),
  /** הפלט של הפותר מהבית offset (מעקב בזמן אמת). */
  getLog: (id: string, offset = 0) =>
    call<RunLog>(`/api/osemosys/runs/${encodeURIComponent(id)}/log?offset=${offset}`),
  /** הפרמטרים שנשמרו עם ההרצה. */
  getParameters: (id: string) => call<RunParameters>(`/api/osemosys/runs/${encodeURIComponent(id)}/parameters`),
  getResult: (id: string, o: CallOptions = {}) =>
    call<RunResult>(`/api/osemosys/runs/${encodeURIComponent(id)}/result`, {}, undefined, o.signal),
  cancelRun: (id: string) => post<unknown>(`/api/osemosys/runs/${encodeURIComponent(id)}/cancel`, {}),
  /** Renames a run (an empty name removes it). */
  renameRun: (id: string, name: string) =>
    call<Run>(`/api/osemosys/runs/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
  /** Deletes a finished run with its result, log and parameters. */
  deleteRun: (id: string) => call<unknown>(`/api/osemosys/runs/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
