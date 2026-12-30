import { describe, expect, it } from 'vitest';
import { J_PER_M3_GAS } from '../../model/units';
import { cleanFuelShare, cumulativeCost, cumulativeGasBcm, importedShare, yearCost } from './runKpis';

const row = (source: string, electricity: number, fuelImport: number, year = 2035) => ({
  year,
  source,
  electricity,
  hydrogen: 0,
  fuelImport,
});

const sources = [
  { key: 'gas', inputFuel: 'NaturalGas' },
  { key: 'lng', inputFuel: 'LNG' },
  { key: 'solar' },
  { key: 'importElectricity' },
  { key: 'importFossil', inputFuel: 'FuelOil' },
  { key: 'importClean', inputFuel: 'CleanFuel' },
  { key: 'hydrogenImport', inputFuel: 'Hydrogen' },
];

describe('run KPIs', () => {
  it('reads the cost of one year, 0 for a missing year', () => {
    const result = { cost: [{ year: 2035, discountedCost: 4e9 }, { year: 2050, discountedCost: 7e9 }] };
    expect(yearCost(result, 2035)).toBe(4e9);
    expect(yearCost(result, 2040)).toBe(0);
  });

  it('computes the clean share of the three fuel imports', () => {
    const production = [row('importClean', 0, 20), row('hydrogenImport', 0, 10), row('importFossil', 0, 70), row('gas', 5, 50)];
    expect(cleanFuelShare({ production }, 2035)).toBeCloseTo(0.3);
    expect(cleanFuelShare({ production }, 2050)).toBe(0);
  });

  it('counts imports over fuel supply plus fuel-free electricity, each fuel once', () => {
    const production = [
      row('gas', 40, 100), // domestic gas: supply, not import (its electricity is not added on top of its fuel)
      row('lng', 10, 25), // imported
      row('importFossil', 0, 25), // imported
      row('solar', 50, 0), // fuel-free power: supply
      row('importElectricity', 50, 0), // imported electricity
    ];
    // imported = 25 + 25 + 50 = 100; supply = fuels 150 + solar 50 + electricity import 50 = 250
    expect(importedShare({ production }, sources, 2035)).toBeCloseTo(0.4);
  });

  it('gives 0 for a year with nothing supplied', () => {
    expect(importedShare({ production: [] }, sources, 2035)).toBe(0);
    expect(cleanFuelShare({ production: [] }, 2035)).toBe(0);
  });

  it('sums the cost through a year, inclusive', () => {
    const cost = [{ year: 2025, discountedCost: 1 }, { year: 2035, discountedCost: 4 }, { year: 2050, discountedCost: 7 }];
    expect(cumulativeCost({ cost }, 2035)).toBe(5);
    expect(cumulativeCost({ cost }, 2050)).toBe(12);
    expect(cumulativeCost({ cost }, 2020)).toBe(0);
  });

  it('sums the gas and LNG imports through a year in BCM, other sources left out', () => {
    const oneBcm = J_PER_M3_GAS * 1e9;
    const production = [
      row('gas', 0, 2 * oneBcm, 2025),
      row('lng', 0, oneBcm, 2035),
      row('coal', 0, 5 * oneBcm, 2035),
      row('gas', 0, 4 * oneBcm, 2050),
    ];
    expect(cumulativeGasBcm({ production }, 2035)).toBeCloseTo(3);
    expect(cumulativeGasBcm({ production }, 2050)).toBeCloseTo(7);
    expect(cumulativeGasBcm({ production }, 2020)).toBe(0);
  });
});
