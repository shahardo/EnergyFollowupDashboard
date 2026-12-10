import { describe, expect, it } from 'vitest';
import type { SourceRule } from '../schema';
import { fromGW as GW } from './units';
import {
  FUEL_RULE_KEYS,
  POWER_RULE_KEYS,
  defaultRule,
  fuelBandOf,
  fuelBandRule,
  fuelShareAt,
  isFuelRuleKey,
  rateFactor,
  retargetRule,
  ruleCapacity,
  smooth,
} from './rules';

const rule = (patch: Partial<SourceRule> = {}): SourceRule => ({
  mode: 'rule',
  start: 2030,
  initial: 0,
  rate: GW(1),
  rampYears: 0,
  ...patch,
});

describe('smooth', () => {
  it('is 0 up to 0, 1 from 1, and 0.5 in the middle', () => {
    expect(smooth(-1)).toBe(0);
    expect(smooth(0)).toBe(0);
    expect(smooth(0.5)).toBe(0.5);
    expect(smooth(1)).toBe(1);
    expect(smooth(2)).toBe(1);
  });
});

describe('ruleCapacity and rateFactor', () => {
  it('builds nothing before the start year and in a mode other than rule', () => {
    expect(ruleCapacity(rule(), 2029)).toBe(0);
    expect(ruleCapacity(rule({ mode: 'points' }), 2040)).toBe(0);
    expect(ruleCapacity(rule({ mode: 'residual' }), 2040)).toBe(0);
  });

  it('adds `initial` once and `rate` every year from the start year, inclusive', () => {
    expect(ruleCapacity(rule({ initial: GW(2) }), 2030)).toBe(GW(3));
    expect(ruleCapacity(rule({ initial: GW(2) }), 2034)).toBe(GW(7));
  });

  it('ramps the rate in over rampYears and is capped by total', () => {
    const r = rule({ rampYears: 4 });
    expect(ruleCapacity(r, 2030)).toBeCloseTo(GW(1) * smooth(0.25), 3);
    expect(ruleCapacity(r, 2033)).toBeCloseTo(GW(1) * (smooth(0.25) + smooth(0.5) + smooth(0.75) + 1), 3);
    expect(ruleCapacity(rule({ total: GW(2.5) }), 2040)).toBe(GW(2.5));
  });

  it('rateFactor is what one W/yr has built: the capacity of a unit rate, without initial or total', () => {
    const r = rule({ rampYears: 3, initial: GW(5), total: GW(1) });
    expect(rateFactor(r, 2029)).toBe(0);
    expect(rateFactor(r, 2035)).toBeCloseTo(ruleCapacity({ ...r, initial: 0, rate: 1, total: undefined }, 2035), 12);
    expect(rateFactor(rule(), 2032)).toBe(3);
  });
});

describe('retargetRule', () => {
  it('scales initial, rate and total by target / built, so every year scales alike', () => {
    const r = rule({ initial: GW(1), total: GW(10) });
    const built = ruleCapacity(r, 2040);
    const next = retargetRule(r, 2040, built * 2);
    expect(ruleCapacity(next, 2040)).toBeCloseTo(built * 2, 3);
    expect(ruleCapacity(next, 2035)).toBeCloseTo(ruleCapacity(r, 2035) * 2, 3);
    expect(next.total).toBeCloseTo(GW(20), 3);
  });

  it('a rule that has built nothing takes its rate from the target', () => {
    const next = retargetRule(rule({ rate: 0 }), 2040, GW(11));
    expect(ruleCapacity(next, 2040)).toBeCloseTo(GW(11), 3);
  });

  it('never goes below 0 and raises a total the target exceeds', () => {
    expect(retargetRule(rule(), 2040, -5).rate).toBe(0);
    expect(retargetRule(rule({ rate: 0, total: GW(1) }), 2040, GW(5)).total).toBe(GW(5));
  });
});

describe('defaultRule', () => {
  it('starts at the earliest build year, or the year after the base year, at 0.5 GW a year', () => {
    expect(defaultRule({}, 2025)).toMatchObject({ mode: 'rule', start: 2026, rate: GW(0.5), initial: 0, rampYears: 0 });
    expect(defaultRule({ earliestYear: 2035 }, 2025).start).toBe(2035);
    expect(defaultRule({ earliestYear: 2020 }, 2025).start).toBe(2026);
  });

  it('is limited by the source maxBuildRate', () => {
    expect(defaultRule({ maxBuildRate: GW(0.2) }, 2025).rate).toBe(GW(0.2));
  });
});

describe('fuel bands', () => {
  it('isFuelRuleKey knows the two fuel bands and no power channel', () => {
    for (const k of FUEL_RULE_KEYS) expect(isFuelRuleKey(k)).toBe(true);
    for (const k of POWER_RULE_KEYS) expect(isFuelRuleKey(k)).toBe(false);
    expect(isFuelRuleKey('gas')).toBe(false);
  });

  it('a band ramps linearly from 0 at its start year to its share at the horizon', () => {
    const band = fuelBandRule(0.2, 2030, 2050);
    expect(fuelShareAt(band, 2030)).toBe(0);
    expect(fuelShareAt(band, 2040)).toBeCloseTo(0.1, 12);
    expect(fuelShareAt(band, 2050)).toBeCloseTo(0.2, 12);
    expect(fuelBandOf(band, 2050)).toEqual({ share: 0.2, start: 2030 });
  });

  it('a start at or after the horizon is a step, and no rule has no share', () => {
    const step = fuelBandRule(0.3, 2050, 2050);
    expect(fuelShareAt(step, 2049)).toBe(0);
    expect(fuelShareAt(step, 2050)).toBe(0.3);
    expect(fuelShareAt(undefined, 2040)).toBe(0);
    expect(fuelShareAt(rule({ mode: 'residual' }), 2040)).toBe(0);
  });
});
