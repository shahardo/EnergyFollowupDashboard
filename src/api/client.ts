/**
 * The client of the Python server (backend/api). The server is optional: when it is not available (GitHub Pages, the Artifact) the dashboard
 * works entirely in the browser and the optimisation tab is hidden. Base address: VITE_API_URL if set at build time, else the same origin (when the site
 * is served by the server, for example on Google Cloud Run).
 */
import { z } from 'zod';
import type { DemandScenario, SupplyScenario, SystemOverrides } from '../schema';
import {
  AutoAdjustResultSchema,
  HealthSchema,
  RunLogSchema,
  RunParametersSchema,
  RunResultSchema,
  RunSchema,
  ScenarioMetaSchema,
  type Health,
  type RunMode,
} from './schemas';

/**
 * Checks the build-time server address: empty means the same origin; otherwise it must be HTTPS (the run token and the
 * scenarios travel to it), except for a local server (`localhost`, `127.0.0.1`, `[::1]`). Returns the address without a
 * trailing slash, or `null` when it is not acceptable (the app then runs without a server, never on a plain-HTTP one).
 */
export function checkApiBase(raw: string | undefined): string | null {
  const value = (raw ?? '').trim().replace(/\/$/, '');
  if (!value) return '';
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol === 'https:' || (url.protocol === 'http:' && local)) return value;
  return null;
}

const checkedBase = checkApiBase(import.meta.env.VITE_API_URL as string | undefined);
/** The server's address (empty = the same origin); `API_DISABLED` when the configured address was refused. */
const API_BASE = checkedBase ?? '';
const API_DISABLED = checkedBase === null;

/** The HTTP methods that only read: they go without the run token (the server leaves reads open). */
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** The headers a request carries: JSON when it has a body, and the run token only on a write. */
export function requestHeaders(method: string, hasBody: boolean, runToken: string | null): Record<string, string> {
  return {
    ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
    ...(runToken && !READ_METHODS.has(method.toUpperCase()) ? { 'X-Run-Token': runToken } : {}),
  };
}

export type {
  AutoAdjustResult,
  Health,
  Run,
  RunLog,
  RunMode,
  RunParameters,
  RunResult,
  RunStatus,
  RunTechnology,
  ScenarioMeta,
  Span,
} from './schemas';

/**
 * A log chunk this long (in characters) may not be the last one: the server sends at most `LOG_CHUNK` = 256 KiB bytes
 * per read (backend/api/store.py), and a chunk of multi-byte text has fewer characters, so "nearly full" is this.
 */
export const LOG_CHUNK_NEARLY_FULL_CHARS = 200_000;

/** The longest run name the server keeps (`RUN_NAME_MAX` in backend/api/store.py). */
export const RUN_NAME_MAX = 80;

/** A server error, with its status code. */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** How long to wait for the server check, and how many attempts (a sleeping server wakes slowly). */
const HEALTH_TIMEOUT_MS = 25_000;
const HEALTH_ATTEMPTS = 2;
/** How long to wait for a run submission: longer than the server's solver time limit (30 minutes). */
const SUBMIT_TIMEOUT_MS = 35 * 60_000;

let token: string | null = null;
/** The run token (when the server requires it for writes). */
export const setApiToken = (t: string | null) => {
  token = t;
};

/** Options of a read call: a signal the caller aborts (a newer request, unmount). */
export interface CallOptions {
  signal?: AbortSignal;
}

/** Whether an error is a request the caller aborted on purpose (to be ignored, not shown). */
export const isAbortError = (e: unknown): boolean => e instanceof DOMException && e.name === 'AbortError';

/** A Zod schema of an answer, with its inferred type (the schemas of `./schemas`). */
type Schema<T> = z.ZodType<T, unknown>;

/** The first problem of a failed parse, as `path: message` (what the user and the logs need to find the bad field). */
function describeIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  return issue ? `${issue.path.join('.') || '(root)'}: ${issue.message}` : 'invalid';
}

/** Marks a response body that is not JSON (an HTML 502 page from a proxy, for example). */
const NOT_JSON = Symbol('not-json');

/** Parses a response body: empty is `null`, JSON is its value, anything else is `NOT_JSON` (never throws). */
export function parseBody(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return NOT_JSON;
  }
}

/** The server's `detail` string of an error body, if it has one. */
function errorDetail(body: unknown): string | null {
  const detail = (body as { detail?: unknown } | null | undefined)?.detail;
  return typeof detail === 'string' ? detail : null;
}

/**
 * One request. With a `schema` the answer is validated: a body that does not match is an `ApiError` (502) naming the
 * bad field, so a wrong or old server cannot push malformed data into the stores or the charts.
 */
async function call<T = unknown>(
  path: string,
  schema?: Schema<T>,
  init: RequestInit = {},
  timeoutMs = 30_000,
  signal?: AbortSignal,
): Promise<T> {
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
      headers: { ...requestHeaders(init.method ?? 'GET', !!init.body, token), ...init.headers },
    });
    const text = await res.text();
    const body = parseBody(text);
    if (!res.ok) throw new ApiError(res.status, errorDetail(body) ?? res.statusText);
    if (body === NOT_JSON) throw new ApiError(502, 'unexpected response from the server (not JSON)');
    if (!schema) return body as T;
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new ApiError(502, `unexpected response from the server (${describeIssue(parsed.error)})`);
    return parsed.data;
  } catch (e) {
    // A timeout is an error the user should see; an abort by the caller is not (it keeps its AbortError).
    if (timedOut && isAbortError(e)) throw new ApiError(0, 'timeout');
    throw e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

const post = <T = unknown>(path: string, schema: Schema<T> | undefined, body: unknown, timeoutMs?: number, signal?: AbortSignal) =>
  call<T>(path, schema, { method: 'POST', body: JSON.stringify(body) }, timeoutMs, signal);

/** Whether the optimisation-run calls answer from the demo data instead of the server (see `setDemoApi`). */
let demoApi = false;

/** Switches the optimisation-run calls to the demo data (debugging the optimisation tab without a server) or back to the server. */
export function setDemoApi(on: boolean): void {
  demoApi = on;
}

/** The demo answers, loaded on first use (their own chunk, with the sample run's data). */
const loadDemo = async () => (await import('./demo')).demo;

/** The server's operations. */
export const api = {
  /**
   * Whether the server is alive (null if it is unavailable or is not our server). Long wait and one more attempt: a sleeping server (Cloud Run) wakes
   * within a few tens of seconds; with no server (GitHub Pages) the 404 answer comes at once and there is no wait. An answer that is not in the shape of our health
   * (an ApiError from the schema) means "not our server".
   */
  health: async (): Promise<Health | null> => {
    if (API_DISABLED) return null;
    for (let attempt = 0; attempt < HEALTH_ATTEMPTS; attempt++) {
      try {
        return await call('/api/health', HealthSchema, {}, HEALTH_TIMEOUT_MS);
      } catch (e) {
        if (e instanceof ApiError) return null; // The server answered, and there is no API here
      }
    }
    return null;
  },
  /** Auto-adjust on the server (the same result as autoAdjust in the browser). */
  autoAdjust: (demand: DemandScenario, supply: SupplyScenario) =>
    post('/api/auto-adjust', AutoAdjustResultSchema, { demand, supply }),
  listScenarios: () => call('/api/scenarios', z.array(ScenarioMetaSchema)),
  getScenario: (id: string) => call(`/api/scenarios/${encodeURIComponent(id)}`),
  saveScenario: (file: unknown) => post('/api/scenarios', ScenarioMetaSchema, file),
  deleteScenario: (id: string) => call(`/api/scenarios/${encodeURIComponent(id)}`, undefined, { method: 'DELETE' }),
  /** Submits a run; on a server with RUN_IN_REQUEST the answer comes only when the run has ended. */
  submitRun: (
    req: {
      demand: DemandScenario;
      supply: SupplyScenario;
      runMode: RunMode;
      system?: SystemOverrides;
      /** The run's display name (optional). */
      name?: string;
    },
    o: CallOptions = {},
  ) => (demoApi ? loadDemo().then((d) => d.submitRun(req)) : post('/api/osemosys/runs', RunSchema, req, SUBMIT_TIMEOUT_MS, o.signal)),
  /** The latest runs, newest first (the server's default is 20; up to 500). */
  listRuns: (limit?: number, o: CallOptions = {}) =>
    demoApi
      ? loadDemo().then((d) => d.listRuns(limit))
      : call(`/api/osemosys/runs${limit ? `?limit=${limit}` : ''}`, z.array(RunSchema), {}, undefined, o.signal),
  getRun: (id: string, o: CallOptions = {}) =>
    demoApi
      ? loadDemo().then((d) => d.getRun(id))
      : call(`/api/osemosys/runs/${encodeURIComponent(id)}`, RunSchema, {}, undefined, o.signal),
  /** The solver output from byte offset (live follow). */
  getLog: (id: string, offset = 0) =>
    demoApi
      ? loadDemo().then((d) => d.getLog(id, offset))
      : call(`/api/osemosys/runs/${encodeURIComponent(id)}/log?offset=${offset}`, RunLogSchema),
  /** The parameters saved with the run. */
  getParameters: (id: string) =>
    demoApi
      ? loadDemo().then((d) => d.getParameters(id))
      : call(`/api/osemosys/runs/${encodeURIComponent(id)}/parameters`, RunParametersSchema),
  getResult: (id: string, o: CallOptions = {}) =>
    demoApi
      ? loadDemo().then((d) => d.getResult(id))
      : call(`/api/osemosys/runs/${encodeURIComponent(id)}/result`, RunResultSchema, {}, undefined, o.signal),
  cancelRun: (id: string) =>
    demoApi ? loadDemo().then((d) => d.cancelRun()) : post(`/api/osemosys/runs/${encodeURIComponent(id)}/cancel`, undefined, {}),
  /** Renames a run (an empty name removes it). */
  renameRun: (id: string, name: string) =>
    demoApi
      ? loadDemo().then((d) => d.renameRun(id, name))
      : call(`/api/osemosys/runs/${encodeURIComponent(id)}`, RunSchema, { method: 'PATCH', body: JSON.stringify({ name }) }),
  /** Deletes a finished run with its result, log and parameters. */
  deleteRun: (id: string) =>
    demoApi ? loadDemo().then((d) => d.deleteRun(id)) : call(`/api/osemosys/runs/${encodeURIComponent(id)}`, undefined, { method: 'DELETE' }),
};
