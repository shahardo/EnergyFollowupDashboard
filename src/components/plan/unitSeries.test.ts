import { describe, expect, it } from 'vitest';
import { fromGW, fromTWh } from '../../model/units';
import { energyFactor, fuelValue, ratioOf, supplyValue, unitInfo } from './unitSeries';

describe('total-energy unit', () => {
  it('converts J to million toe, PJ and TWh', () => {
    const j = fromTWh(100);
    expect(j * energyFactor('twh')).toBeCloseTo(100, 9);
    expect(j * energyFactor('pj')).toBeCloseTo(360, 9);
    expect(j * energyFactor('mtoe')).toBeCloseTo(8.598, 3);
  });

  it('drives the toe mode only; electricity TWh stays TWh', () => {
    expect(ratioOf('toe', undefined, 'pj')).toBe(energyFactor('pj'));
    expect(ratioOf('twh', undefined, 'pj')).toBe(energyFactor('twh'));
    expect(fuelValue('toe', 'importFossil', fromTWh(1), 'twh')).toBeCloseTo(1, 9);
    expect(unitInfo('toe', 'pj')).toEqual({ unit: 'PJ', digits: 0 });
    expect(unitInfo('toe').unit).toBe('מיליון שעט"ן');
    expect(unitInfo('twh', 'pj').unit).toBe('TWh');
  });
});

describe('power modes', () => {
  // 49.5 GW of solar at a 0.05 capacity credit: GW shows the installed power, GWeff the firm power.
  const p = { year: 2050, source: 'solar', power: fromGW(49.5), energy: fromTWh(82), firmPower: fromGW(2.475) };

  it('GW is installed capacity, GWeff is firm capacity', () => {
    expect(supplyValue('gw')(p)).toBeCloseTo(49.5, 9);
    expect(supplyValue('gweff')(p)).toBeCloseTo(2.475, 9);
  });

  it('fuels have no power value', () => {
    expect(fuelValue('gw', 'importFossil', fromTWh(1))).toBe(0);
    expect(fuelValue('gweff', 'importFossil', fromTWh(1))).toBe(0);
  });
});
