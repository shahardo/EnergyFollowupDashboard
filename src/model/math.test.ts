import { describe, expect, it } from 'vitest';
import { clamp, lerpSeries, linearShare, round2, roundPower, roundUpPower, sumByYear } from './math';
import { fromGW as GW } from './units';

describe('math helpers', () => {
  it('clamp', () => {
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-1, 0, 1)).toBe(0);
    expect(clamp(0.4, 0, 1)).toBe(0.4);
  });

  it('linearShare ramps 0..1 and handles a degenerate range', () => {
    expect(linearShare(2025, 2025, 2050)).toBe(0);
    expect(linearShare(2050, 2025, 2050)).toBe(1);
    expect(linearShare(2060, 2025, 2050)).toBe(1);
    expect(linearShare(2030, 2025, 2035)).toBeCloseTo(0.5);
    expect(linearShare(2024, 2025, 2025)).toBe(0);
    expect(linearShare(2025, 2025, 2025)).toBe(1);
  });

  it('roundUpPower rounds W up to 0.01 GW but tolerates float noise; roundPower rounds', () => {
    expect(roundUpPower(GW(1.231))).toBe(1.24e9);
    expect(roundUpPower(GW(1.23))).toBe(1.23e9);
    expect(roundUpPower(GW(1.2300000001))).toBe(1.23e9);
    expect(roundPower(GW(1.234))).toBe(1.23e9);
    expect(round2(1.234)).toBe(1.23);
  });
});

describe('lerpSeries', () => {
  const pts = [
    { year: 2030, v: 10 },
    { year: 2040, v: 20 },
    { year: 2040, v: 30 },
    { year: 2050, v: 50 },
  ];
  const at = (y: number, before?: 'flat' | 'zero') => lerpSeries(pts, y, (p) => p.v, before);
  it('is linear between points, exact at a point, and steps at a repeated year', () => {
    expect(at(2035)).toBe(15);
    expect(at(2030)).toBe(10);
    expect(at(2040)).toBe(20);
    expect(at(2045)).toBe(40);
  });
  it('holds the last value after the end, and the first (flat) or 0 (zero) before the start', () => {
    expect(at(2060)).toBe(50);
    expect(at(2020)).toBe(10);
    expect(at(2020, 'zero')).toBe(0);
    expect(at(2030, 'zero')).toBe(10);
  });
  it('is 0 without points', () => {
    expect(lerpSeries([], 2030, (p: { year: number }) => p.year)).toBe(0);
  });
});

describe('sumByYear', () => {
  it('sums per year in order of first appearance', () => {
    const out = sumByYear(
      [
        { year: 2031, x: 1 },
        { year: 2030, x: 2 },
        { year: 2031, x: 4 },
      ],
      () => ({ x: 0 }),
      (t, p) => {
        t.x += p.x;
      },
    );
    expect([...out.entries()]).toEqual([
      [2031, { x: 5 }],
      [2030, { x: 2 }],
    ]);
  });
});
