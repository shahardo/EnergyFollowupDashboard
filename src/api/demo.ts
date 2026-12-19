/**
 * Demo data for the optimisation tab, for debugging the interface without a server (the ⚙ modal's "show the optimisation tab
 * without a server" option). It answers the same calls as the server's `/api/osemosys/runs` routes from a small in-memory list of
 * runs built from a real (trimmed) solve: the fixture's three model years are stretched to every year 2025..2050 by linear
 * interpolation, so the tables and charts have a full range. Nothing here is a real result. Loaded on demand (its own chunk).
 */
import type { RunMode } from './schemas';
import {
  RunLogSchema,
  RunParametersSchema,
  RunResultSchema,
  RunSchema,
  type RunLog,
  type RunParameters,
  type RunResult,
} from './schemas';
import { ApiError } from './client';
import parametersFixture from './fixtures/run-parameters.json';
import resultFixture from './fixtures/run-result.json';

type Run = ReturnType<typeof RunSchema.parse>;
type Row = Record<string, unknown> & { year: number };

const FIRST_YEAR = 2025;
const LAST_YEAR = 2050;
/** Every model year of the demo runs. */
export const DEMO_YEARS = Array.from({ length: LAST_YEAR - FIRST_YEAR + 1 }, (_, i) => FIRST_YEAR + i);

/** The value at `x` of the line through sorted points (flat outside them). */
function lerp(points: [number, number][], x: number): number {
  const first = points[0]!;
  const last = points[points.length - 1]!;
  if (x <= first[0]) return first[1];
  if (x >= last[0]) return last[1];
  const i = points.findIndex((p) => p[0] >= x);
  const [x0, y0] = points[i - 1]!;
  const [x1, y1] = points[i]!;
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
}

/**
 * Rows with a `year` stretched to `years`: the rows are grouped by their non-numeric fields (source, carrier…) and every numeric
 * field is interpolated linearly in the year.
 */
export function expandRows<T extends Row>(rows: T[], years: number[], scale = 1): T[] {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const key = JSON.stringify(Object.entries(r).filter(([, v]) => typeof v !== 'number'));
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const out: T[] = [];
  for (const group of groups.values()) {
    group.sort((a, b) => a.year - b.year);
    for (const year of years) {
      const row: Record<string, unknown> = { ...group[0], year };
      for (const [k, v] of Object.entries(group[0]!)) {
        if (typeof v === 'number' && k !== 'year') row[k] = lerp(group.map((g) => [g.year, g[k] as number]), year) * scale;
      }
      out.push(row as T);
    }
  }
  return out;
}

/**
 * A demo result: the fixture over every year, with emissions (and so the whole result's CO₂) scaled by `emissionsScale`.
 * With a `target` (a fraction of the base year's CO₂ in the horizon year) it is a run with an emissions target: the
 * emissions follow the cap path (a straight line from the base year), what the model's own emissions exceed it by is
 * removed (a negative `cdr` band) and the implied carbon price rises to the removal price ($100/t).
 */
export function demoResult(emissionsScale = 1, target?: number): RunResult {
  const f = resultFixture as unknown as RunResult;
  const co2 = (rows: { year: number; co2: number }[]) => expandRows(rows, DEMO_YEARS, emissionsScale);
  const gross = co2(f.emissions);
  const base = {
    ...f,
    years: DEMO_YEARS,
    capacity: expandRows(f.capacity, DEMO_YEARS),
    production: expandRows(f.production, DEMO_YEARS),
    endUse: f.endUse ? expandRows(f.endUse, DEMO_YEARS) : undefined,
    emissions: gross,
    emissionsBySource: f.emissionsBySource ? co2(f.emissionsBySource) : undefined,
    cost: expandRows(f.cost, DEMO_YEARS),
  };
  if (target === undefined) return RunResultSchema.parse(base);
  const baseCo2 = gross[0]!.co2;
  const last = DEMO_YEARS[DEMO_YEARS.length - 1]!;
  const path = DEMO_YEARS.filter((y) => y > 2026).map((y) => ({ year: y, co2: baseCo2 * (1 - ((1 - target) * (y - 2026)) / (last - 2026)) }));
  const cap = new Map(path.map((p) => [p.year, p.co2]));
  const removed = new Map(gross.map((e) => [e.year, Math.max(0, e.co2 - (cap.get(e.year) ?? Infinity))]));
  return RunResultSchema.parse({
    ...base,
    emissions: gross.map((e) => ({ year: e.year, co2: e.co2 - (removed.get(e.year) ?? 0) })),
    emissionsBySource: [
      ...(base.emissionsBySource ?? []),
      ...DEMO_YEARS.map((year) => ({ year, source: 'cdr', co2: -(removed.get(year) ?? 0) })),
    ],
    emissionTarget: {
      target,
      baseCo2,
      path,
      impliedPrice: path.map((p) => ({ year: p.year, price: (removed.get(p.year) ?? 0) > 0 ? 0.1 : 0.06 * ((p.year - 2026) / (last - 2026)) })),
    },
  });
}

/** Demo parameters: the fixture's per-year tables extended to every year, with an optional rising carbon price ($/t per year). */
export function demoParameters(mode: RunMode, carbonPerYear = 0, target?: number): RunParameters {
  const f = parametersFixture as unknown as RunParameters;
  const first = f.system.years[0]!;
  return RunParametersSchema.parse({
    ...f,
    system: {
      ...f.system,
      runMode: mode,
      years: DEMO_YEARS,
      carbonPrice: DEMO_YEARS.map((y) => (carbonPerYear > 0 && y >= 2030 ? 25 + carbonPerYear * (y - 2030) : 0)),
      ...(target === undefined ? {} : { emissionTarget: target, cdrPrice: DEMO_YEARS.map(() => 100) }),
    },
    // The fixture has three years: the line through its first and last points, continued over the whole range
    demand: f.demand.map((d) => {
      const slope = (d.values[d.values.length - 1]! - d.values[0]!) / (f.system.years.length - 1);
      return { ...d, values: DEMO_YEARS.map((y) => Math.max(0, d.values[0]! + slope * (y - first))) };
    }),
  });
}

const LOG = (mode: string) =>
  [
    '[demo] this is sample output, not a real solver run',
    `[demo] building the model (${mode})`,
    'Running HiGHS 1.14.0: Copyright (c) 2025 HiGHS under MIT licence terms',
    'LP has 61240 rows; 58716 cols; 241553 nonzeros',
    'Presolving model',
    '  Iteration        Objective     Infeasibilities num(sum)',
    '          0     0.0000000000e+00 Pr: 0(0) 0s',
    '       8216     7.7136008234e+11 Pr: 0(0) 4s',
    'Optimal - objective value 7.7136008234e+11',
    '[demo] writing results',
    '',
  ].join('\n');

interface DemoRun {
  run: Run;
  scale: number;
  carbon: number;
  /** The run's emissions target (a fraction of the base year's CO₂), if it has one. */
  target?: number;
  log: string;
}

const iso = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
const finished = (id: string, name: string, runMode: RunMode, ago: number, seconds: number): Run => ({
  id,
  name,
  runMode,
  status: 'done',
  createdAt: iso(ago),
  startedAt: iso(ago),
  finishedAt: iso(ago - seconds / 60),
  seconds,
});

let runs: DemoRun[] = [
  { run: finished('demo-4', 'דמו: יעד פליטות 20%', 'free', 10, 24), scale: 1, carbon: 0, target: 0.2, log: LOG('free') },
  { run: finished('demo-3', 'דמו: עם מחיר פחמן', 'capped', 25, 21), scale: 0.8, carbon: 3, log: LOG('capped') },
  { run: finished('demo-2', 'דמו: הרצה חופשית', 'free', 90, 20), scale: 1, carbon: 0, log: LOG('free') },
  {
    run: {
      id: 'demo-1',
      name: 'דמו: הרצה שנכשלה',
      runMode: 'follow',
      status: 'failed',
      createdAt: iso(240),
      startedAt: iso(240),
      finishedAt: iso(239),
      seconds: 42,
      error: 'the model is infeasible (demo)',
    },
    scale: 1,
    carbon: 0,
    log: `${LOG('follow').split('Optimal')[0]}Infeasible\n[demo] the model is infeasible (demo)\n`,
  },
];
let counter = 5;

const find = (id: string): DemoRun => {
  const r = runs.find((x) => x.run.id === id);
  if (!r) throw new ApiError(404, 'run not found');
  return r;
};

/** The demo server's answers: the same calls as `api` for the optimisation runs. */
export const demo = {
  listRuns: (limit = 20): Run[] => runs.slice(0, limit).map((r) => r.run),
  getRun: (id: string): Run => find(id).run,
  getLog: (id: string, offset = 0): RunLog => {
    const r = find(id);
    return RunLogSchema.parse({ text: r.log.slice(offset), offset: r.log.length, status: r.run.status });
  },
  getParameters: (id: string): RunParameters => {
    const r = find(id);
    return demoParameters(r.run.runMode ?? 'free', r.carbon, r.target);
  },
  getResult: (id: string): RunResult => {
    const r = find(id);
    if (r.run.status !== 'done') throw new ApiError(404, 'no result');
    return demoResult(r.scale, r.target);
  },
  /** A demo run ends at once, as a server that answers when the run is over. */
  submitRun: (req: { runMode: RunMode; name?: string }): Run => {
    const id = `demo-${counter++}`;
    const run = finished(id, req.name ?? '', req.runMode, 0, 20);
    runs = [{ run, scale: req.runMode === 'free' ? 1 : 0.9, carbon: 0, log: LOG(req.runMode) }, ...runs];
    return run;
  },
  cancelRun: (): void => undefined,
  renameRun: (id: string, name: string): Run => {
    const r = find(id);
    r.run = { ...r.run, name: name.trim() || undefined };
    return r.run;
  },
  deleteRun: (id: string): void => {
    find(id);
    runs = runs.filter((r) => r.run.id !== id);
  },
};
