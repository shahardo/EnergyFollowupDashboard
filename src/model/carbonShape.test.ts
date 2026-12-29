import { describe, expect, it } from 'vitest';
import { anchorYears, carbonSummary, cdrPriceAt, isNoCarbon, pathFromShape, samePath, setAnchorPrice } from './carbonShape';
import { carbonPriceAt } from './lcoe';

describe('pathFromShape', () => {
  it('none has no points; flat has one at the start year', () => {
    expect(pathFromShape({ kind: 'none' }, 2050).points).toEqual([]);
    expect(pathFromShape({ kind: 'flat', startYear: 2025, price: 0.05 }, 2050).points).toEqual([{ year: 2025, price: 0.05 }]);
  });

  it('ramp is a straight line between two points, flat after the end', () => {
    const p = pathFromShape({ kind: 'ramp', startYear: 2030, price: 0.025, endYear: 2050, endPrice: 0.125 }, 2050);
    expect(p.points).toEqual([{ year: 2030, price: 0.025 }, { year: 2050, price: 0.125 }]);
    expect(carbonPriceAt(p, 2040)).toBeCloseTo(0.075, 12);
    expect(carbonPriceAt(p, 2060)).toBe(0.125);
    expect(carbonPriceAt(p, 2020)).toBe(0);
  });

  it('a ramp with a from-year holds the start price from there up to the start year', () => {
    const p = pathFromShape({ kind: 'ramp', startYear: 2030, price: 0.025, endYear: 2050, endPrice: 0.125, fromYear: 2025 }, 2050);
    expect(p.points).toEqual([{ year: 2025, price: 0.025 }, { year: 2030, price: 0.025 }, { year: 2050, price: 0.125 }]);
    expect(carbonPriceAt(p, 2027)).toBe(0.025);
    // no extra point when the ramp starts at or before the from-year
    expect(pathFromShape({ kind: 'ramp', startYear: 2025, price: 0.025, endYear: 2050, endPrice: 0.125, fromYear: 2025 }, 2050).points).toHaveLength(2);
  });

  it('a ramp whose end year is not after its start is just the start point', () => {
    expect(pathFromShape({ kind: 'ramp', startYear: 2030, price: 0.05, endYear: 2030, endPrice: 0.1 }, 2050).points).toEqual([{ year: 2030, price: 0.05 }]);
  });

  it('linear rise gives one point per year and reaches the horizon value', () => {
    const p = pathFromShape({ kind: 'linear', startYear: 2030, price: 0.025, perYear: 0.00625 }, 2050);
    expect(p.points).toHaveLength(21);
    expect(carbonPriceAt(p, 2040)).toBeCloseTo(0.0875, 12);
    expect(carbonPriceAt(p, 2050)).toBeCloseTo(0.15, 12);
    expect(carbonPriceAt(p, 2029)).toBe(0); // 0 before the first point
  });

  it('a cap stops the rise: the last point is the cap and later years stay flat', () => {
    const p = pathFromShape({ kind: 'linear', startYear: 2030, price: 0.05, perYear: 0.01, cap: 0.1 }, 2050);
    expect(p.points[p.points.length - 1]).toEqual({ year: 2035, price: 0.1 });
    expect(carbonPriceAt(p, 2050)).toBe(0.1);
  });

  it('a yearly percent rise compounds', () => {
    const p = pathFromShape({ kind: 'percent', startYear: 2030, price: 0.05, rate: 0.1 }, 2040);
    expect(carbonPriceAt(p, 2033)).toBeCloseTo(0.05 * 1.1 ** 3, 12);
  });

  it('a zero increase collapses to one point', () => {
    expect(pathFromShape({ kind: 'linear', startYear: 2030, price: 0.05, perYear: 0 }, 2050).points).toHaveLength(1);
    expect(pathFromShape({ kind: 'percent', startYear: 2030, price: 0, rate: 0.1 }, 2050).points).toHaveLength(1);
  });
});

describe('custom anchors', () => {
  it('are every 5 years from the base year and end at the horizon', () => {
    expect(anchorYears(2025, 2050)).toEqual([2025, 2030, 2035, 2040, 2045, 2050]);
    expect(anchorYears(2025, 2048)).toEqual([2025, 2030, 2035, 2040, 2045, 2048]);
  });

  it('editing one anchor keeps the others as the path had them', () => {
    const anchors = anchorYears(2025, 2050);
    const flat = { points: [{ year: 2030, price: 0.05 }] };
    const next = setAnchorPrice(flat, anchors, 2040, 0.1);
    expect(next.points.map((p) => p.price)).toEqual([0, 0.05, 0.05, 0.1, 0.05, 0.05]);
    expect(setAnchorPrice(next, anchors, 2040, -1).points[3]!.price).toBe(0); // never negative
  });
});

describe('summary and equality', () => {
  it('classifies a path', () => {
    expect(isNoCarbon({ points: [] })).toBe(true);
    expect(carbonSummary({ points: [{ year: 2025, price: 0 }] })).toEqual({ kind: 'none' });
    expect(carbonSummary({ points: [{ year: 2025, price: 0.05 }] })).toEqual({ kind: 'flat', price: 0.05 });
    expect(
      carbonSummary({
        points: [
          { year: 2030, price: 0.025 },
          { year: 2050, price: 0.15 },
        ],
      }),
    ).toEqual({ kind: 'varying', from: 0.025, to: 0.15, fromYear: 2030, toYear: 2050 });
  });

  it('compares points', () => {
    const a = { points: [{ year: 2025, price: 0.05 }] };
    expect(samePath(a, { points: [{ year: 2025, price: 0.05 }] })).toBe(true);
    expect(samePath(a, { points: [{ year: 2030, price: 0.05 }] })).toBe(false);
  });
});

describe('cdrPriceAt', () => {
  const path = { points: [{ year: 2030, price: 0.2 }, { year: 2050, price: 0.1 }] };

  it('holds the first price before the first point (removal is never free), unlike a carbon price', () => {
    expect(cdrPriceAt(path, 2025)).toBe(0.2);
    expect(carbonPriceAt(path, 2025)).toBe(0);
  });

  it('is linear between the points and flat after the last', () => {
    expect(cdrPriceAt(path, 2040)).toBeCloseTo(0.15);
    expect(cdrPriceAt(path, 2060)).toBe(0.1);
  });

  it('setAnchorPrice can read the other anchors with it', () => {
    const anchors = [2025, 2030, 2050];
    expect(setAnchorPrice(path, anchors, 2050, 0.3, cdrPriceAt).points.map((p) => p.price)).toEqual([0.2, 0.2, 0.3]);
    expect(setAnchorPrice(path, anchors, 2050, 0.3).points.map((p) => p.price)).toEqual([0, 0.2, 0.3]);
  });
});
