import { describe, expect, it } from 'vitest';
import type { SourceRule, SupplyScenario, SupplySource } from '../schema';
import { topUpEveryYear } from './autofill';
import { computeGap } from './gap';
import { existingFleet } from './priority';
import { applyRules, ruleCurveOf } from './scenarioPlan';
import { computeSupply, sourceCapacity } from './supply';
import { fromGW as GW, fromTWh as TWh } from './units';

const source = (key: string, patch: Partial<SupplySource> = {}): SupplySource => ({
  key,
  label: key,
  enabled: true,
  renewable: false,
  capacity: [{ year: 2025, power: 0 }],
  capacityFactor: 0.5,
  capacityCredit: 0.5,
  ...patch,
});
const rule = (patch: Partial<SourceRule> = {}): SourceRule => ({
  mode: 'rule',
  start: 2027,
  initial: 0,
  rate: GW(1),
  rampYears: 0,
  ...patch,
});
const scenario = (sources: SupplySource[]): SupplyScenario => ({
  id: 'x',
  name: 'x',
  sources,
  fillPriority: sources.map((s) => s.key),
});
const totals = [2025, 2026, 2027, 2028, 2029, 2030].map((year) => ({ year, energy: TWh(20), peak: GW(3) }));

describe('ruleCurveOf', () => {
  it('is the fleet in the base year plus what the rule has built, one point a year, rounded to 0.01 GW', () => {
    const s = scenario([source('solar', { capacity: [{ year: 2025, power: GW(1) }], rule: rule() })]);
    const curve = ruleCurveOf(s, 'solar', 2025, 2030);
    expect(curve.map((p) => p.year)).toEqual([2025, 2026, 2027, 2028, 2029, 2030]);
    expect(curve.map((p) => p.power / GW(1))).toEqual([1, 1, 2, 3, 4, 5]);
  });

  it('is capped by the source maxPower', () => {
    const s = scenario([source('solar', { maxPower: GW(3.5), rule: rule() })]);
    expect(ruleCurveOf(s, 'solar', 2025, 2030).at(-1)!.power).toBe(GW(3.5));
  });

  it('leaves a source with no rule, a detached rule and a fuel band as they are', () => {
    const plain = source('solar', { capacity: [{ year: 2025, power: GW(2) }] });
    expect(ruleCurveOf(scenario([plain]), 'solar', 2025, 2030)).toEqual(plain.capacity);
    const detached = { ...plain, rule: rule({ mode: 'points' }) };
    expect(ruleCurveOf(scenario([detached]), 'solar', 2025, 2030)).toEqual(plain.capacity);
    const band = source('importClean', { rule: rule({ rate: 0.01 }) });
    expect(ruleCurveOf(scenario([band]), 'importClean', 2025, 2030)).toEqual(band.capacity);
    expect(ruleCurveOf(scenario([]), 'nothing', 2025, 2030)).toEqual([]);
  });
});

describe('applyRules', () => {
  it('writes the rule curves, and the gas fills what is left', () => {
    const s = scenario([
      source('solar', { capacityFactor: 0.25, capacityCredit: 0.1, rule: rule() }),
      source('gas', {
        capacityFactor: 0.8,
        capacityCredit: 0.9,
        rule: { mode: 'residual', start: 0, initial: 0, rate: 0, rampYears: 0 },
      }),
    ]);
    const out = applyRules(s, totals);
    expect(sourceCapacity(out.sources[0]!, 2029)).toBe(GW(3));
    const gap = computeGap(totals, computeSupply(out, totals.map((t) => t.year)), out);
    for (const g of gap) {
      expect(g.gapEnergy).toBeLessThan(TWh(1e-6));
      expect(g.peakGap).toBeLessThan(GW(1e-6));
    }
  });

  it('does nothing without demand years', () => {
    const s = scenario([source('solar', { rule: rule() })]);
    expect(applyRules(s, [])).toBe(s);
  });
});

describe('existingFleet', () => {
  const s = scenario([
    source('a', { capacity: [{ year: 2025, power: GW(2) }, { year: 2040, power: GW(9) }], maxPower: GW(5) }),
    source('b', { capacity: [{ year: 2025, power: GW(0) }] }),
    source('c', { capacity: [{ year: 2025, power: GW(1) }], retireYear: 2030 }),
  ]);

  it('keeps the base-year power flat, turns a source with no fleet off, and takes the caps given', () => {
    const f = existingFleet(s, 2025, new Set(), 2040, { a: GW(7), b: null });
    expect(f.sources[0]!.capacity).toEqual([{ year: 2025, power: GW(2) }]);
    expect(f.sources[0]!.maxPower).toBe(GW(7));
    expect(f.sources[1]!.enabled).toBe(false);
    expect(f.sources[1]!.maxPower).toBeUndefined();
    expect(f.sources[2]!.capacity).toEqual([{ year: 2025, power: GW(1) }]);
  });

  it('phases a retiring source out linearly to the retire year, or at once if that is not after the base year', () => {
    const f = existingFleet(s, 2025, new Set(['a', 'b']), 2035, {});
    expect(f.sources[0]!.capacity).toEqual([
      { year: 2025, power: GW(2) },
      { year: 2035, power: 0 },
    ]);
    expect(sourceCapacity(f.sources[0]!, 2030)).toBe(GW(1));
    expect(f.sources[1]!.capacity).toEqual([{ year: 2025, power: 0 }]);
    expect(existingFleet(s, 2025, new Set(['a']), 2025, {}).sources[0]!.capacity).toEqual([{ year: 2025, power: 0 }]);
  });
});

describe('topUpEveryYear', () => {
  it('closes the gap left between anchor years, year by year', () => {
    const s = scenario([source('gas', { capacityFactor: 0.8, capacityCredit: 0.9 })]);
    const out = topUpEveryYear(totals, s);
    const gap = computeGap(totals, computeSupply(out, totals.map((t) => t.year)), out);
    for (const g of gap) {
      expect(g.gapEnergy).toBeLessThan(TWh(1e-6));
      expect(g.peakGap).toBeLessThan(GW(1e-6));
    }
  });

  it('builds nothing in a source before its start year, and nothing in a disabled one', () => {
    const s = scenario([
      source('late', { capacityFactor: 0.8, capacityCredit: 0.9 }),
      source('off', { enabled: false }),
      source('gas', { capacityFactor: 0.8, capacityCredit: 0.9 }),
    ]);
    const out = topUpEveryYear(totals, { ...s, fillPriority: ['late', 'off', 'gas'] }, { startYear: { late: 2029 } });
    expect(sourceCapacity(out.sources[0]!, 2027)).toBe(0);
    expect(out.sources[1]!.enabled).toBe(false);
    expect(sourceCapacity(out.sources[2]!, 2027)).toBeGreaterThan(0);
  });

  it('is a no-op without demand years', () => {
    const s = scenario([source('gas')]);
    expect(topUpEveryYear([], s)).toBe(s);
  });
});
