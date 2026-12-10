import { describe, expect, it } from 'vitest';
import { baselineSupply } from '../data/baseline';
import type { SupplyScenario } from '../schema';
import { cumulativeGasBcm, gasFleet, kpiYears, peakGasFleet } from './kpis';
import { fuelRatios } from './fuel';
import { computeSupply } from './supply';
import { fromGW, J_PER_M3_GAS, M3_PER_BCM } from './units';
import { yearRange } from './years';

/** A scenario with just a gas plant, an LNG terminal, a retiring coal plant and solar. */
const small = (): SupplyScenario => {
  const base = structuredClone(baselineSupply);
  const keep = (key: string, capacity: { year: number; power: number }[], extra: object = {}) => ({
    ...base.sources.find((s) => s.key === key)!,
    enabled: true,
    capacity,
    ...extra,
  });
  return {
    ...base,
    sources: [
      keep('gas', [{ year: 2025, power: fromGW(10) }, { year: 2035, power: fromGW(14) }, { year: 2050, power: fromGW(6) }]),
      keep('lng', [{ year: 2025, power: 0 }, { year: 2030, power: fromGW(2) }, { year: 2050, power: fromGW(2) }], {
        retireYear: 2045,
      }),
      keep('solar', [{ year: 2025, power: fromGW(5) }, { year: 2050, power: fromGW(30) }]),
    ],
  };
};

describe('gas fleet KPI', () => {
  const years = yearRange(2025, 2050);
  it('sums the gas-burning sources only, honouring retire years', () => {
    const fleet = gasFleet(small(), years);
    expect(fleet[0]).toEqual({ year: 2025, power: fromGW(10) });
    // 2035: gas 14 GW + LNG 2 GW (flat from 2030).
    expect(fleet.find((p) => p.year === 2035)!.power).toBeCloseTo(fromGW(16), 3);
    // LNG retires in 2045: 2045 is gas only (between 14 GW in 2035 and 6 GW in 2050: 14 − 8 × 10/15).
    expect(fleet.find((p) => p.year === 2045)!.power).toBeCloseTo(fromGW(14 - (8 * 10) / 15), 3);
  });

  it('finds the peak and the year it happens in', () => {
    const peak = peakGasFleet(gasFleet(small(), years))!;
    expect(peak.year).toBe(2035);
    expect(peak.power).toBeCloseTo(fromGW(16), 3);
    expect(peakGasFleet([])).toBeUndefined();
  });
});

describe('cumulative gas use', () => {
  const scenario = small();
  const years = yearRange(2025, 2050);
  const power = computeSupply(scenario, years);

  it('counts the gas burnt for power, from the first year to the given year inclusive', () => {
    const ratios = fuelRatios(power, years);
    let expected = 0;
    for (const r of ratios) {
      if (r.year > 2035) break;
      expected += r.gasVolumePerJ * power.filter((p) => p.year === r.year).reduce((a, p) => a + p.energy, 0);
    }
    expect(cumulativeGasBcm(scenario, power, [], 2035)).toBeCloseTo(expected / M3_PER_BCM, 9);
    expect(cumulativeGasBcm(scenario, power, [], 2035)).toBeGreaterThan(0);
  });

  it('adds the direct gas and grows with the year', () => {
    const direct = years.map((year) => ({ year, energy: J_PER_M3_GAS * M3_PER_BCM })); // 1 BCM a year
    const powerOnly = cumulativeGasBcm(scenario, power, [], 2030);
    expect(cumulativeGasBcm(scenario, power, direct, 2030)).toBeCloseTo(powerOnly + 6, 9); // 2025..2030 = 6 years
    expect(cumulativeGasBcm(scenario, power, direct, 2050)).toBeGreaterThan(cumulativeGasBcm(scenario, power, direct, 2035));
  });

  it('equals the sum of the yearly values (what the CSV shows)', () => {
    const yearly = years.map((y) => cumulativeGasBcm(scenario, power, [], y) - (y > 2025 ? cumulativeGasBcm(scenario, power, [], y - 1) : 0));
    const total = yearly.reduce((a, b) => a + b, 0);
    expect(cumulativeGasBcm(scenario, power, [], 2050)).toBeCloseTo(total, 9);
  });
});

describe('kpiYears', () => {
  it('is the target year and the horizon, ascending, once when they coincide', () => {
    expect(kpiYears(2035, 2050)).toEqual([2035, 2050]);
    expect(kpiYears(2050, 2035)).toEqual([2035, 2050]);
    expect(kpiYears(2050, 2050)).toEqual([2050]);
  });

  it('leaves out a year the series does not have', () => {
    expect(kpiYears(2035, 2050, [2025, 2050])).toEqual([2050]);
    expect(kpiYears(2035, 2050, [])).toEqual([]);
  });
});
