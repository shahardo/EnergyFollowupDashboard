import { describe, expect, it } from 'vitest';
import {
  J_PER_MWH,
  J_PER_TWH,
  SECONDS_PER_YEAR,
  W_PER_GW,
  energyOf,
  fromDunamPerMW,
  fromGW,
  fromMW,
  fromPct,
  fromTWh,
  fromUsdPerTonne,
  toBCM,
  toDunamPerMW,
  toGW,
  toKm2,
  toMt,
  toMtoe,
  toPct,
  toTWh,
  toUsdPerMWh,
  toUsdPerTonne,
} from './units';
import { yearRange } from './years';

describe('units', () => {
  it('a year is 8760 hours of 3600 seconds', () => {
    expect(SECONDS_PER_YEAR).toBe(8760 * 3600);
  });

  it('display converters are inverses of each other', () => {
    expect(toTWh(fromTWh(12.5))).toBeCloseTo(12.5, 12);
    expect(toGW(fromGW(3.2))).toBeCloseTo(3.2, 12);
    expect(fromMW(1000)).toBe(fromGW(1));
    expect(toPct(fromPct(37))).toBeCloseTo(37, 12);
    expect(fromDunamPerMW(toDunamPerMW(0.0125))).toBeCloseTo(0.0125, 15);
    expect(fromUsdPerTonne(toUsdPerTonne(0.05))).toBeCloseTo(0.05, 15);
  });

  it('1 GW at a capacity factor of 1 for a year is 8.76 TWh', () => {
    expect(toTWh(energyOf(W_PER_GW, 1))).toBeCloseTo(8.76, 12);
    expect(energyOf(0, 0.9)).toBe(0);
    expect(energyOf(W_PER_GW, 0)).toBe(0);
  });

  it('J per TWh and per MWh', () => {
    expect(J_PER_TWH).toBe(3.6e15);
    expect(J_PER_MWH * 1e6).toBe(J_PER_TWH);
  });

  it('other display units', () => {
    expect(toMtoe(fromTWh(1))).toBeCloseTo(0.086, 3);
    expect(toBCM(2e9)).toBe(2);
    expect(toMt(1e9)).toBe(1);
    expect(toKm2(1e6)).toBe(1);
    expect(toUsdPerTonne(0.05)).toBeCloseTo(50, 12);
    expect(toUsdPerMWh(1 / J_PER_MWH)).toBeCloseTo(1, 12);
  });
});

describe('yearRange', () => {
  it('lists every year from the first to the last, inclusive', () => {
    expect(yearRange(2025, 2028)).toEqual([2025, 2026, 2027, 2028]);
    expect(yearRange(2030, 2030)).toEqual([2030]);
    expect(yearRange(2031, 2030)).toEqual([]);
  });
});
