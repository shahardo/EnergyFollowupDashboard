import { describe, expect, it } from 'vitest';
import { SUPPLY_PRESETS } from '../data/baseline';
import { planPresets } from '../data/scenarioPlan';
import type { SourceRule } from '../schema';
import { fuelBandOf, fuelBandRule, fuelShareAt, ruleCapacity } from './rules';
import { linearShare } from './math';

describe('fuel band rules', () => {
  for (const policy of SUPPLY_PRESETS) {
    it(`round-trips the ${policy} policy's clean-fuel and hydrogen bands exactly`, () => {
      for (const band of [planPresets[policy].cleanFuels, planPresets[policy].hydrogen]) {
        const rule = fuelBandRule(band.share, band.start, 2050);
        expect(fuelBandOf(rule, 2050)).toEqual(band);
        // the share follows share · linearShare(year, start, horizon), as the plan params always said
        for (let y = 2025; y <= 2050; y++) {
          const old = y < band.start ? 0 : band.share * linearShare(y, band.start, 2050);
          expect(fuelShareAt(rule, y)).toBeCloseTo(old, 12);
        }
      }
    });
  }

  it('reads the share at the horizon and the last year without a share', () => {
    const rule = fuelBandRule(0.35, 2032, 2050);
    expect(rule).toMatchObject({ mode: 'rule', start: 2033 });
    expect(fuelBandOf(rule, 2050)).toEqual({ share: 0.35, start: 2032 });
    expect(fuelShareAt(rule, 2032)).toBe(0);
    expect(fuelShareAt(rule, 2050)).toBeCloseTo(0.35, 12);
  });

  it('is a step in the start year when the start is not before the horizon', () => {
    const rule = fuelBandRule(0.2, 2050, 2050);
    expect(fuelShareAt(rule, 2049)).toBe(0);
    expect(fuelShareAt(rule, 2050)).toBeCloseTo(0.2, 12);
    expect(fuelBandOf(rule, 2050)).toEqual({ share: 0.2, start: 2050 });
  });

  it('counts a detached (points mode) rule, treats a missing rule as 0 and caps at 1', () => {
    const rule = fuelBandRule(0.2, 2030, 2050);
    const detached: SourceRule = { ...rule, mode: 'points' };
    expect(ruleCapacity(detached, 2050)).toBe(0); // a points rule builds no capacity...
    expect(fuelShareAt(detached, 2050)).toBeCloseTo(0.2, 12); // ...but a detached fuel band still stands for its share
    expect(fuelShareAt(undefined, 2050)).toBe(0);
    expect(fuelShareAt({ ...rule, rate: 1, total: undefined }, 2050)).toBe(1);
    expect(fuelShareAt({ mode: 'residual', start: 0, initial: 0, rate: 0, rampYears: 0 }, 2050)).toBe(0);
  });
});
