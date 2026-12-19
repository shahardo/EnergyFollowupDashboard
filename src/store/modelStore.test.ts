import { beforeEach, describe, expect, it } from 'vitest';
import { effectiveLcoeSystem, sampleSystem } from '../data/lcoeSystem';
import { flatCarbon, lcoe } from '../model/lcoe';
import { supplyPresets } from '../data/baseline';
import { NO_OVERRIDES, normalizeOverrides, overridesForRun, useModelStore } from './modelStore';
import { lcoeFor } from './useLcoe';

const st = () => useModelStore.getState();
const RISING = {
  points: [
    { year: 2030, price: 0.025 },
    { year: 2050, price: 0.15 },
  ],
};

describe('model store', () => {
  beforeEach(() => st().clear());

  it('starts with no overrides, and what is sent with a run is then nothing', () => {
    expect(st().overrides).toBe(NO_OVERRIDES);
    expect(overridesForRun(st().overrides)).toBeUndefined();
  });

  it('keeps an emissions target (0 = net zero) and drops it when cleared', () => {
    st().setEmissionTarget(0.2);
    expect(st().overrides).toEqual({ emissionTarget: 0.2 });
    st().setEmissionTarget(0);
    expect(st().overrides).toEqual({ emissionTarget: 0 });
    expect(overridesForRun(st().overrides)).toEqual({ emissionTarget: 0 });
    st().setEmissionTarget(undefined);
    expect(st().overrides).toBe(NO_OVERRIDES);
  });

  it('a removal price equal to the sample ($100/t, from any year) is no override; another one is kept', () => {
    st().setCdrPrice({ points: [{ year: 2030, price: sampleSystem.cdrPrice }] });
    expect(st().overrides).toBe(NO_OVERRIDES);
    const path = { points: [{ year: 2030, price: 0.2 }, { year: 2050, price: 0.08 }] };
    st().setCdrPrice(path);
    expect(st().overrides).toEqual({ cdrPrice: path });
    st().setCdrPrice(undefined);
    expect(st().overrides).toBe(NO_OVERRIDES);
  });

  it('keeps only the differences from the sample', () => {
    st().setDiscountRate(0.08);
    st().setCarbonPrice(RISING);
    st().setFuelPrice('NaturalGas', 1e-8);
    expect(st().overrides).toEqual({ discountRate: 0.08, carbonPrice: RISING, fuelPrices: { NaturalGas: 1e-8 } });
    expect(overridesForRun(st().overrides)).toBe(st().overrides);
    // typing the sample value back, or clearing the field, removes the override
    st().setDiscountRate(sampleSystem.discountRate);
    st().setFuelPrice('NaturalGas', sampleSystem.fuels.find((f) => f.commodity === 'NaturalGas')!.price);
    st().setCarbonPrice({ points: [{ year: 2025, price: 0 }] });
    expect(st().overrides).toEqual({});
    st().setReserveMargin(1.3);
    st().setReserveMargin(undefined);
    expect(st().overrides).toEqual({});
  });

  it('a horizon-year fuel price is an override only when it differs from the base-year price', () => {
    const gasSample = sampleSystem.fuels.find((f) => f.commodity === 'NaturalGas')!.price;
    st().setFuelPriceEnd('NaturalGas', gasSample * 2);
    expect(st().overrides).toEqual({ fuelPricesEnd: { NaturalGas: gasSample * 2 } });
    st().setFuelPriceEnd('NaturalGas', gasSample); // back to the base price = flat
    expect(st().overrides).toEqual({});
    // follows a changed base-year price: an end price equal to it is dropped
    st().setFuelPrice('NaturalGas', 1e-8);
    st().setFuelPriceEnd('NaturalGas', 1e-8);
    expect(st().overrides).toEqual({ fuelPrices: { NaturalGas: 1e-8 } });
    st().clear();
    expect(normalizeOverrides({ fuelPricesEnd: { Unobtainium: 1 } })).toEqual({});
  });

  it('the natural-gas limits are overrides until removed, go with the run, and survive a reload of the saved state', () => {
    st().setGasAnnualMax(8e9);
    st().setGasTotalMax(3e11);
    expect(st().overrides).toEqual({ gasAnnualMax: 8e9, gasTotalMax: 3e11 });
    expect(overridesForRun(st().overrides)).toEqual({ gasAnnualMax: 8e9, gasTotalMax: 3e11 });
    const saved = JSON.parse(JSON.stringify({ overrides: st().overrides }));
    st().clear();
    const merged = useModelStore.persist.getOptions().merge!(saved, st()) as ReturnType<typeof st>;
    expect(merged.overrides).toEqual({ gasAnnualMax: 8e9, gasTotalMax: 3e11 });
    st().setGasAnnualMax(undefined);
    st().setGasTotalMax(undefined);
    expect(st().overrides).toBe(NO_OVERRIDES);
  });

  it('clear() resets every override', () => {
    st().setReserveMargin(1.2);
    st().setCarbonPrice(flatCarbon(0.05, 2025));
    st().clear();
    expect(st().overrides).toBe(NO_OVERRIDES);
  });

  it('a fuel price for a commodity the model does not import is dropped', () => {
    expect(normalizeOverrides({ fuelPrices: { Unobtainium: 1, Coal: 1e-9 } }).fuelPrices).toEqual({ Coal: 1e-9 });
    expect(normalizeOverrides({ fuelPrices: { Unobtainium: 1 } })).toEqual({});
  });

  it('invalid saved state falls back to the current (no overrides); valid saved state is loaded and normalised', () => {
    const merge = useModelStore.persist.getOptions().merge!;
    const current = st();
    expect(merge({ overrides: { discountRate: 5 } }, current).overrides).toBe(NO_OVERRIDES);
    expect(merge({ overrides: { carbonPrice: { points: [{ year: 2040, price: 1 }, { year: 2030, price: 1 }] } } }, current).overrides).toBe(
      NO_OVERRIDES,
    );
    expect(merge('garbage', current).overrides).toBe(NO_OVERRIDES);
    expect(merge(undefined, current).overrides).toBe(NO_OVERRIDES);
    expect(merge({ overrides: { reserveMargin: 1.2, discountRate: sampleSystem.discountRate } }, current).overrides).toEqual({
      reserveMargin: 1.2,
    });
  });

  it('an edit that changes nothing keeps the same object (no render loop, no recomputed LCOE table)', () => {
    st().setDiscountRate(undefined);
    expect(st().overrides).toBe(NO_OVERRIDES);
    st().setReserveMargin(1.2);
    const a = st().overrides;
    st().setReserveMargin(1.2);
    expect(st().overrides).toBe(a);
    st().setReserveMargin(1.25);
    expect(st().overrides).not.toBe(a);
  });
});

describe('the LCOE reads the overrides', () => {
  const supply = supplyPresets.medium.declared;
  const gas = supply.sources.find((s) => s.key === 'gas')!;

  it('is the sample system without overrides, and each override changes the LCOE', () => {
    const base = effectiveLcoeSystem({}, 2025);
    expect(base.discountRate).toBe(sampleSystem.discountRate);
    const at = (o: Parameters<typeof effectiveLcoeSystem>[0]) => lcoe(gas, effectiveLcoeSystem(o, 2025), 2025)!.lcoe;
    const ref = at({});
    expect(at({ discountRate: 0.1 })).not.toBe(ref);
    expect(at({ fuelPrices: { NaturalGas: 1.5e-8 } })).toBeGreaterThan(ref);
    expect(at({ carbonPrice: RISING })).toBeGreaterThan(ref);
    expect(at({ fuelPrices: { Coal: 1e-8 } })).toBe(ref); // a price the gas plant doesn't use
  });

  it('a fuel price that changes to the horizon year moves the LCOE between the two flat prices', () => {
    const p0 = sampleSystem.fuels.find((f) => f.commodity === 'NaturalGas')!.price;
    const at = (o: Parameters<typeof effectiveLcoeSystem>[0]) => lcoe(gas, effectiveLcoeSystem(o, 2025, 2050), 2025)!.lcoe;
    const flat = at({});
    const rising = at({ fuelPricesEnd: { NaturalGas: p0 * 2 } });
    const high = at({ fuelPrices: { NaturalGas: p0 * 2 } });
    expect(rising).toBeGreaterThan(flat);
    expect(rising).toBeLessThan(high);
    // no horizon year (or an end price equal to the start): no path
    expect(effectiveLcoeSystem({ fuelPricesEnd: { NaturalGas: p0 * 2 } }, 2025).fuelPaths).toEqual({});
    expect(effectiveLcoeSystem({ fuelPricesEnd: { NaturalGas: p0 } }, 2025, 2050).fuelPaths).toEqual({});
  });

  it('the cached table follows the overrides object', () => {
    const base = lcoeFor(supply, 2025, NO_OVERRIDES);
    expect(lcoeFor(supply, 2025, NO_OVERRIDES)).toBe(base);
    const carbon = { carbonPrice: flatCarbon(0.1, 2025) };
    const priced = lcoeFor(supply, 2025, carbon);
    expect(priced).not.toBe(base);
    const row = (t: typeof base) => t.rows.find((r) => r.key === 'gas')!.lcoe!;
    expect(row(priced)).toBeGreaterThan(row(base));
  });
});
