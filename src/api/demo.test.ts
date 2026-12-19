import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, setDemoApi } from './client';
import { DEMO_YEARS, demo, demoParameters, demoResult, expandRows } from './demo';
import { RunParametersSchema, RunResultSchema } from './schemas';
import { isDemoActive } from '../store/apiStore';

afterEach(() => {
  setDemoApi(false);
  vi.unstubAllGlobals();
});

describe('expandRows', () => {
  it('interpolates every numeric field per group and keeps the others', () => {
    const rows = [
      { year: 2025, source: 'a', v: 0 },
      { year: 2027, source: 'a', v: 4 },
      { year: 2025, source: 'b', v: 10 },
      { year: 2027, source: 'b', v: 10 },
    ];
    const out = expandRows(rows, [2025, 2026, 2027]);
    expect(out.filter((r) => r.source === 'a').map((r) => r.v)).toEqual([0, 2, 4]);
    expect(out.filter((r) => r.source === 'b').map((r) => r.v)).toEqual([10, 10, 10]);
  });
});

describe('demo data', () => {
  it('has a result and parameters that match the server schemas, over every year', () => {
    const result = demoResult();
    expect(RunResultSchema.safeParse(result).success).toBe(true);
    expect(result.years).toEqual(DEMO_YEARS);
    expect(new Set(result.capacity.map((r) => r.year)).size).toBe(DEMO_YEARS.length);
    const params = demoParameters('capped', 3);
    expect(RunParametersSchema.safeParse(params).success).toBe(true);
    expect(params.system.carbonPrice).toHaveLength(DEMO_YEARS.length);
    expect(params.system.carbonPrice![0]).toBe(0);
    expect(params.system.carbonPrice!.at(-1)).toBeGreaterThan(0);
    expect(params.demand[0]!.values).toHaveLength(DEMO_YEARS.length);
  });

  it('a run with an emissions target follows its cap, removes the rest and has an implied price', () => {
    const result = demoResult(1, 0.2);
    expect(RunResultSchema.safeParse(result).success).toBe(true);
    const t = result.emissionTarget!;
    const last = DEMO_YEARS.at(-1)!;
    expect(t.path.at(-1)!.co2).toBeCloseTo(0.2 * t.baseCo2);
    expect(result.emissions.find((e) => e.year === last)!.co2).toBeCloseTo(t.path.at(-1)!.co2);
    const cdr = result.emissionsBySource!.filter((e) => e.source === 'cdr');
    expect(cdr).toHaveLength(DEMO_YEARS.length);
    expect(cdr.find((e) => e.year === last)!.co2).toBeLessThan(0);
    expect(t.impliedPrice.at(-1)!.price).toBeCloseTo(0.1);
    const params = demoParameters('free', 0, 0.2);
    expect(RunParametersSchema.safeParse(params).success).toBe(true);
    expect(params.system.emissionTarget).toBe(0.2);
    expect(demo.getResult('demo-4').emissionTarget).toBeDefined();
  });

  it('scales the emissions of a run', () => {
    const base = demoResult().emissions.at(-1)!.co2;
    expect(demoResult(0.5).emissions.at(-1)!.co2).toBeCloseTo(base / 2);
  });

  it('lists runs, serves the log from an offset, submits, renames and deletes', () => {
    const list = demo.listRuns();
    expect(list.map((r) => r.status)).toContain('failed');
    const done = list.find((r) => r.status === 'done')!;
    const log = demo.getLog(done.id);
    expect(demo.getLog(done.id, log.offset)).toMatchObject({ text: '', offset: log.offset });
    expect(() => demo.getResult(list.find((r) => r.status === 'failed')!.id)).toThrow(ApiError);
    const made = demo.submitRun({ runMode: 'free', name: 'x' });
    expect(demo.listRuns()[0]!.id).toBe(made.id);
    expect(demo.renameRun(made.id, ' y ').name).toBe('y');
    demo.deleteRun(made.id);
    expect(() => demo.getRun(made.id)).toThrow(ApiError);
  });
});

describe('the client in demo mode', () => {
  it('answers the run calls without the network, and goes back to the server when switched off', async () => {
    const fetchMock = vi.fn(async () => new Response('[]', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    setDemoApi(true);
    const runs = await api.listRuns();
    expect(runs.length).toBeGreaterThan(0);
    expect((await api.getResult(runs.find((r) => r.status === 'done')!.id)).years).toEqual(DEMO_YEARS);
    expect(fetchMock).not.toHaveBeenCalled();
    setDemoApi(false);
    expect(await api.listRuns()).toEqual([]);
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

describe('isDemoActive', () => {
  it('is on only when the option is on and the server is not online', () => {
    expect(isDemoActive({ demo: true, status: 'offline' })).toBe(true);
    expect(isDemoActive({ demo: true, status: 'unknown' })).toBe(true);
    expect(isDemoActive({ demo: true, status: 'online' })).toBe(false);
    expect(isDemoActive({ demo: false, status: 'offline' })).toBe(false);
  });
});
