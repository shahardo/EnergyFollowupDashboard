import { afterEach, describe, expect, it, vi } from 'vitest';
import { baselineDemand, baselineSupply } from '../data/baseline';
import { autoAdjust } from '../model/autofill';
import { computeDemandSeries } from '../model/series';
import { api, ApiError } from './client';
import params from './fixtures/run-parameters.json';
import result from './fixtures/run-result.json';
import { AutoAdjustResultSchema, HealthSchema, RunParametersSchema, RunResultSchema, RunSchema } from './schemas';

/** Deep copy, so a test can delete fields without touching the shared fixture. */
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

afterEach(() => vi.unstubAllGlobals());

describe('server response schemas', () => {
  it('parses a real run result (captured from a backend solve, trimmed)', () => {
    expect(RunResultSchema.safeParse(result).success).toBe(true);
  });

  it('parses a result from before the optional fields existed', () => {
    const old = copy(result) as Record<string, unknown>;
    for (const k of ['emissionsBySource', 'endUse', 'carbonCharge']) delete old[k];
    expect(RunResultSchema.safeParse(old).success).toBe(true);
  });

  it('rejects a result with a missing array, naming the field', () => {
    const bad = copy(result) as Record<string, unknown>;
    delete bad.capacity;
    const r = RunResultSchema.safeParse(bad);
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues[0]!.path)).toContain('capacity');
  });

  it('parses real run parameters, also the legacy single emission penalty', () => {
    expect(RunParametersSchema.safeParse(params).success).toBe(true);
    const old = copy(params) as { system: Record<string, unknown> };
    delete old.system.carbonPrice;
    old.system.emissionPenalty = 50;
    expect(RunParametersSchema.safeParse(old).success).toBe(true);
  });

  it('rejects parameters without technologies', () => {
    const bad = copy(params) as Record<string, unknown>;
    delete bad.technologies;
    expect(RunParametersSchema.safeParse(bad).success).toBe(false);
  });

  it('parses runs and the health answer, and rejects a run with an unknown status', () => {
    expect(RunSchema.safeParse({ id: 'a', status: 'queued', createdAt: '2026-01-01T00:00:00Z', queuePosition: 0 }).success).toBe(true);
    expect(RunSchema.safeParse({ id: 'a', status: 'weird', createdAt: 'x' }).success).toBe(false);
    expect(
      HealthSchema.safeParse({
        status: 'ok',
        version: '0.1.0',
        osemosys: { model: 'm', solver: 'highs' },
        stateMirror: false,
        tokenRequired: false,
        maxActiveRuns: 1,
      }).success,
    ).toBe(true);
  });

  it('accepts what the browser engine produces for auto-adjust, and rejects a scenario without sources', () => {
    const totals = computeDemandSeries(baselineDemand).totals;
    const good = JSON.parse(JSON.stringify(autoAdjust(totals, baselineSupply))) as {
      scenario: Record<string, unknown>;
    };
    expect(AutoAdjustResultSchema.safeParse(good).success).toBe(true);
    delete good.scenario.sources;
    expect(AutoAdjustResultSchema.safeParse(good).success).toBe(false);
  });
});

describe('the client validates what it receives', () => {
  const answer = (body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })));

  it('returns a valid result unchanged', async () => {
    answer(result);
    expect((await api.getResult('r1')).objective).toBe(result.objective);
  });

  it('throws an ApiError that names the bad field for a malformed result', async () => {
    const bad = copy(result) as Record<string, unknown>;
    delete bad.capacity;
    answer(bad);
    const err = await api.getResult('r1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).message).toContain('capacity');
  });

  it('rejects a malformed auto-adjust answer, so the panel falls back to the browser', async () => {
    answer({ scenario: { id: 'x' }, added: {} });
    await expect(api.autoAdjust(baselineDemand, baselineSupply)).rejects.toBeInstanceOf(ApiError);
  });
});

describe('RunResultSchema cost breakdown', () => {
  it("parses the fixture breakdown, which adds up to each year's cost", () => {
    const r = RunResultSchema.parse(result);
    expect(r.costBreakdown).toHaveLength(r.cost.length);
    for (const [i, c] of r.cost.entries()) {
      const b = r.costBreakdown![i]!;
      expect(b.capital + b.fixed + b.variable + b.fuel + b.salvage).toBeCloseTo(c.discountedCost, -2);
    }
  });

  it('accepts a result without one (an older run)', () => {
    const older: Record<string, unknown> = copy(result);
    delete older.costBreakdown;
    expect(RunResultSchema.parse(older).costBreakdown).toBeUndefined();
  });
});
