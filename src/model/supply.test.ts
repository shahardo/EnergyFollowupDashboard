import { describe, expect, it } from 'vitest';
import { fromGW as GW, toGW, toTWh } from './units';
import type { SupplySource } from '../schema';
import { pchip } from './math';
import { computeSupply, interpolateCapacity, setAnchorSmooth, sourceCapacity } from './supply';

const points = [{ year: 2030, power: GW(10) }, { year: 2025, power: GW(0) }, { year: 2040, power: GW(30) }];

describe('interpolateCapacity', () => {
  it('interpolates linearly between unsorted anchors', () => {
    expect(toGW(interpolateCapacity(points, 2027))).toBeCloseTo(4);
    expect(toGW(interpolateCapacity(points, 2035))).toBeCloseTo(20);
  });
  it('holds flat outside the anchors', () => {
    expect(interpolateCapacity(points, 2020)).toBe(0);
    expect(interpolateCapacity(points, 2050)).toBe(GW(30));
  });
});

const src: SupplySource = {
  key: 'coal', label: 'פחם', enabled: true, renewable: false,
  capacity: [{ year: 2025, power: GW(5) }], capacityFactor: 0.5, capacityCredit: 0.9, retireYear: 2028,
};

describe('sourceCapacity / computeSupply', () => {
  it('drops to zero from the retire year', () => {
    expect(sourceCapacity(src, 2027)).toBe(GW(5));
    expect(sourceCapacity(src, 2028)).toBe(0);
  });
  it('is zero when disabled', () => {
    expect(sourceCapacity({ ...src, enabled: false }, 2025)).toBe(0);
  });
  it('energy = W × CF × seconds per year (TWh = GW × CF × 8.76) and firm = W × credit', () => {
    const [p] = computeSupply({ id: 's', name: 's', sources: [src], fillPriority: [] }, [2025]);
    expect(toTWh(p!.energy)).toBeCloseTo(5 * 0.5 * 8.76);
    expect(toGW(p!.firmPower)).toBeCloseTo(4.5);
  });
});

describe('pchip', () => {
  const xs = [2025, 2030, 2035, 2040, 2045, 2050];

  it('passes through its points and reproduces a line exactly', () => {
    const ys = [1, 4, 2, 9, 9, 3];
    xs.forEach((x, i) => expect(pchip(xs, ys, x)).toBeCloseTo(ys[i]!, 9));
    const line = xs.map((x) => 0.2 * (x - 2025));
    expect(pchip(xs, line, 2033)).toBeCloseTo(1.6, 9);
  });

  it('never overshoots the values around it, and stays flat across a plateau', () => {
    const ys = [0, 0, 0, 10, 10, 10]; // a sharp step: a polynomial would ring on both sides
    for (let x = 2025; x <= 2050; x += 0.25) {
      const v = pchip(xs, ys, x);
      expect(v).toBeGreaterThanOrEqual(-1e-9);
      expect(v).toBeLessThanOrEqual(10 + 1e-9);
    }
    expect(pchip(xs, ys, 2027)).toBeCloseTo(0, 9);
    expect(pchip(xs, ys, 2048)).toBeCloseTo(10, 9);
    const peak = [0, 2, 8, 3, 1, 0];
    for (let x = 2025; x <= 2050; x += 0.25) expect(pchip(xs, peak, x)).toBeLessThanOrEqual(8 + 1e-9);
  });

  it('is monotone where the data is', () => {
    const ys = [0, 1, 1.2, 5, 5.1, 9];
    let prev = -Infinity;
    for (let x = 2025; x <= 2050; x += 0.25) {
      const v = pchip(xs, ys, x);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = v;
    }
  });
});

describe('setAnchorSmooth', () => {
  const visible = [2025, 2030, 2035, 2040, 2045, 2050];
  // A yearly curve: 0.2 GW per year from 2025.
  const yearly = Array.from({ length: 26 }, (_, i) => ({ year: 2025 + i, power: GW(0.2 * i) }));

  it('re-derives the hidden years from the visible ones and keeps the visible anchors', () => {
    const next = setAnchorSmooth(yearly, visible, 2040, GW(5));
    expect(next).toHaveLength(26);
    expect(toGW(next.find((p) => p.year === 2040)!.power)).toBeCloseTo(5);
    expect(toGW(next.find((p) => p.year === 2030)!.power)).toBeCloseTo(1); // untouched visible anchor
    // 2037 lies between 2035 (2 GW) and 2040 (now 5 GW, was 3): stays between its neighbours, no overshoot
    const h = toGW(next.find((p) => p.year === 2037)!.power);
    expect(h).toBeGreaterThan(2);
    expect(h).toBeLessThan(5);
  });

  it('leaves a curve unchanged when the edit restates the current value', () => {
    const next = setAnchorSmooth(yearly, visible, 2040, GW(3));
    next.forEach((p, i) => expect(toGW(p.power)).toBeCloseTo(toGW(yearly[i]!.power), 2));
  });

  it('adds an anchor when the year has none, and never goes below zero', () => {
    const sparse = [{ year: 2025, power: GW(0) }, { year: 2028, power: GW(0) }, { year: 2050, power: GW(10) }];
    const next = setAnchorSmooth(sparse, visible, 2040, GW(0));
    expect(next.some((p) => p.year === 2040)).toBe(true);
    expect(next.every((p) => p.power >= 0)).toBe(true);
  });
});
