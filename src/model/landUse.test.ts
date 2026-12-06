import { describe, expect, it } from 'vitest';
import type { SupplyScenario, SupplySource } from '../schema';
import { computeLandUse, landFootprint, landTotalAt } from './landUse';
import { fromGW } from './units';

const src = (key: string, over: Partial<SupplySource>): SupplySource => ({
  key,
  label: key,
  enabled: true,
  renewable: true,
  capacity: [{ year: 2025, power: fromGW(1) }],
  capacityFactor: 0.2,
  capacityCredit: 0.05,
  ...over,
});
const scenario = (sources: SupplySource[]): SupplyScenario => ({ id: 's', name: 's', sources, fillPriority: [] });
const years = [2025, 2026, 2027, 2030];
const area = (s: SupplyScenario, key: string, year: number) =>
  computeLandUse(s, years).find((p) => p.source === key && p.year === year)!.area;

describe('landFootprint', () => {
  it('falls by the yearly improvement after the base year', () => {
    const s = { landUse: 0.0125, landUseImprovement: 0.02 };
    expect(landFootprint(s, 2025, 2025)).toBe(0.0125);
    expect(landFootprint(s, 2035, 2025)).toBeCloseTo(0.0125 * 0.98 ** 10, 12);
  });
  it('is flat without an improvement and zero without a land use', () => {
    expect(landFootprint({ landUse: 0.003 }, 2050, 2025)).toBe(0.003);
    expect(landFootprint({}, 2050, 2025)).toBe(0);
  });
});

describe('computeLandUse', () => {
  it('gives the existing fleet the base-year footprint and new capacity the improved one', () => {
    const s = scenario([
      src('pv', {
        landUse: 0.01,
        landUseImprovement: 0.1,
        capacity: [{ year: 2025, power: fromGW(1) }, { year: 2030, power: fromGW(6) }],
      }),
    ]);
    expect(area(s, 'pv', 2025)).toBeCloseTo(1e9 * 0.01, 3);
    // 2026: +1 GW at 0.01 × 0.9
    expect(area(s, 'pv', 2026)).toBeCloseTo(1e9 * 0.01 + 1e9 * 0.009, 3);
    // 2030: the fleet is 6 GW; the five additions were built at 0.9^1 … 0.9^5
    const additions = [1, 2, 3, 4, 5].reduce((sum, k) => sum + 1e9 * 0.01 * 0.9 ** k, 0);
    expect(area(s, 'pv', 2030)).toBeCloseTo(1e9 * 0.01 + additions, 3);
    // A later PV vintage needs less land per W than the whole fleet at the base footprint.
    expect(area(s, 'pv', 2030)).toBeLessThan(6e9 * 0.01);
  });
  it('removes land in proportion when capacity retires, and counts nothing for a disabled source', () => {
    const s = scenario([
      src('coal', { landUse: 0.004, retireYear: 2027, capacity: [{ year: 2025, power: fromGW(4) }] }),
      src('off', { landUse: 0.5, enabled: false }),
    ]);
    expect(area(s, 'coal', 2026)).toBeCloseTo(4e9 * 0.004, 3);
    expect(area(s, 'coal', 2027)).toBe(0);
    expect(area(s, 'off', 2030)).toBe(0);
  });
  it('is zero for a source with no land use, and the totals split out PV', () => {
    const s = scenario([
      src('pv', { landUse: 0.0125, profile: 'solar' }),
      src('gas', { landUse: 0.0015, renewable: false }),
      src('rooftop', { landUse: 0, profile: 'solar' }),
    ]);
    const pts = computeLandUse(s, years);
    expect(pts.filter((p) => p.source === 'rooftop').every((p) => p.area === 0)).toBe(true);
    const t = landTotalAt(s, pts, 2025);
    expect(t.pv).toBeCloseTo(1e9 * 0.0125, 3);
    expect(t.total).toBeCloseTo(1e9 * (0.0125 + 0.0015), 3);
  });
});
