import { describe, expect, it } from 'vitest';
import { baselineSupply } from '../data/baseline';
import { catalog } from '../data/catalog';
import { defaultLcoeSystem, sourceOutputs } from '../data/lcoeSystem';
import type { SupplySource } from '../schema';
import {
  breakEvenCarbon,
  capexAt,
  carbonPriceAt,
  defaultBuildYear,
  flatCarbon,
  fuelPriceAt,
  lcoe,
  lcoeTable,
  runningCost,
  type CarbonPath,
  type LcoeSystem,
} from './lcoe';
import { J_PER_MWH, SECONDS_PER_YEAR } from './units';

const BASE = 2025;
const sys = defaultLcoeSystem(BASE);
const withCarbon = (carbonPrice: CarbonPath, s: LcoeSystem = sys): LcoeSystem => ({ ...s, carbonPrice });
const RISING: CarbonPath = {
  points: [
    { year: 2030, price: 0.025 },
    { year: 2050, price: 0.15 },
  ],
};
const src = (key: string): SupplySource => baselineSupply.sources.find((s) => s.key === key)!;

/** The textbook form with a capital recovery factor: valid for a flat carbon price. */
function textbook(s: SupplySource, system: LcoeSystem, price: number, buildYear: number): number {
  const r = system.discountRate;
  const n = s.operatingLife!;
  const crf = r / (1 - (1 + r) ** -n);
  const fuel = s.inputFuel ? (system.fuelPrices[s.inputFuel] ?? 0) / (s.efficiency ?? 1) : 0;
  const perW = (capexAt(s, buildYear, BASE) * crf + (s.fixedCost ?? 0)) / (SECONDS_PER_YEAR * s.capacityFactor);
  return (perW + (s.variableCost ?? 0) + fuel + (s.emissionFactor ?? 0) * price) * J_PER_MWH;
}

const round = { capitalCost: 1, fixedCost: 0.02, capacityFactor: 0.5, operatingLife: 20 };
const fixture = { ...src('wind'), ...round, variableCost: 0, inputFuel: undefined, emissionFactor: 0, capexTrend: 0 };

describe('carbonPriceAt', () => {
  it('is 0 before the first point, linear between, flat after the last', () => {
    expect(carbonPriceAt(RISING, 2029)).toBe(0);
    expect(carbonPriceAt(RISING, 2030)).toBeCloseTo(0.025, 15);
    expect(carbonPriceAt(RISING, 2040)).toBeCloseTo(0.0875, 15);
    expect(carbonPriceAt(RISING, 2080)).toBe(0.15);
    expect(carbonPriceAt({ points: [] }, 2040)).toBe(0);
  });
});

describe('lcoe', () => {
  it('matches a hand-computed fixture', () => {
    const r = 0.05;
    let annuity = 0;
    for (let t = 1; t <= 20; t++) annuity += (1 + r) ** -t;
    const expected = ((1 + 0.02 * annuity) / (annuity * SECONDS_PER_YEAR * 0.5)) * J_PER_MWH;
    expect(lcoe(fixture, sys, BASE, 2030)!.lcoe).toBeCloseTo(expected, 9);
  });

  it('equals the textbook CRF form for every catalogue source at a flat carbon price', () => {
    for (const price of [0, 0.05, 0.2]) {
      const system = withCarbon(flatCarbon(price, BASE));
      for (const s of baselineSupply.sources) {
        const res = lcoe(s, system, BASE);
        if (!res) continue;
        expect(res.lcoe).toBeCloseTo(textbook(s, system, price, res.buildYear), 9);
        const p = res.parts;
        expect(p.capex + p.fixed + p.variable + p.fuel + p.carbon).toBeCloseTo(res.lcoe, 9);
      }
    }
  });

  it('gives the worked-example values of the plan (sample data, build year 2035 for nuclear)', () => {
    expect(lcoe(src('gas'), sys, BASE)!.lcoe).toBeCloseTo(62.7, 0);
    expect(lcoe(src('nuclear'), sys, BASE)!.lcoe).toBeCloseTo(72.1, 0);
    expect(lcoe(src('geothermal'), sys, BASE)!.lcoe).toBeCloseTo(72.6, 0);
  });

  it('a path that rises after the build year is between the flat price at its first and last year', () => {
    const gas = src('gas');
    const at = (c: CarbonPath) => lcoe(gas, withCarbon(c), BASE, 2035)!.lcoe;
    expect(at(RISING)).toBeGreaterThan(at(flatCarbon(0.025, 2030)));
    expect(at(RISING)).toBeLessThan(at(flatCarbon(0.15, 2030)));
  });

  it('a later build year raises the LCOE under a rising path', () => {
    const gas = src('gas');
    const at = (y: number) => lcoe(gas, withCarbon(RISING), BASE, y)!.lcoe;
    expect(at(2030)).toBeLessThan(at(2035));
    expect(at(2035)).toBeLessThan(at(2040));
  });

  it('holds the last price flat beyond the path: extending the path by hand changes nothing', () => {
    const gas = src('gas');
    const extended: CarbonPath = { points: [...RISING.points, { year: 2120, price: 0.15 }] };
    expect(lcoe(gas, withCarbon(RISING), BASE, 2035)!.lcoe).toBeCloseTo(
      lcoe(gas, withCarbon(extended), BASE, 2035)!.lcoe,
      12,
    );
  });

  it('reads the discount rate, fuel prices and carbon path from the system', () => {
    const gas = src('gas');
    const base = lcoe(gas, sys, BASE)!.lcoe;
    expect(lcoe(gas, { ...sys, discountRate: 0.08 }, BASE)!.lcoe).toBeGreaterThan(base);
    expect(lcoe(gas, { ...sys, fuelPrices: { NaturalGas: 1e-8 } }, BASE)!.lcoe).toBeGreaterThan(base);
    expect(lcoe(gas, withCarbon(flatCarbon(0.05, BASE)), BASE)!.lcoe).toBeGreaterThan(base);
  });

  it('a fuel price path is averaged over the plant life, discounted (first price before it, last after)', () => {
    const gas = src('gas');
    const p0 = sys.fuelPrices.NaturalGas!;
    const flatPath: CarbonPath = { points: [{ year: 2000, price: p0 }] };
    // a one-point path = the flat price
    expect(lcoe(gas, { ...sys, fuelPaths: { NaturalGas: flatPath } }, BASE)!.lcoe).toBeCloseTo(lcoe(gas, sys, BASE)!.lcoe, 9);
    // a path that doubles by the last year costs more than flat and less than doubled from the start
    const build = defaultBuildYear(gas, BASE);
    const rising: CarbonPath = { points: [{ year: build, price: p0 }, { year: build + gas.operatingLife!, price: 2 * p0 }] };
    const v = lcoe(gas, { ...sys, fuelPaths: { NaturalGas: rising } }, BASE)!;
    expect(v.parts.fuel).toBeGreaterThan(lcoe(gas, sys, BASE)!.parts.fuel);
    expect(v.parts.fuel).toBeLessThan(lcoe(gas, { ...sys, fuelPrices: { NaturalGas: 2 * p0! } }, BASE)!.parts.fuel);
    expect(fuelPriceAt({ ...sys, fuelPaths: { NaturalGas: rising } }, 'NaturalGas', build - 5)).toBe(p0);
  });

  it('has none for a source running on electricity or without a life', () => {
    expect(lcoe(src('hydrogenGreen'), sys, BASE)).toBeNull();
    expect(lcoe({ ...fixture, operatingLife: undefined }, sys, BASE)).toBeNull();
  });
});

describe('runningCost', () => {
  it('is variable + fuel + CO₂ and moves with the carbon price in that year', () => {
    const gas = src('gas');
    const at0 = runningCost(gas, sys, 2035)!;
    expect(at0).toBeCloseTo(44, 0);
    const c50 = withCarbon(flatCarbon(0.05, BASE));
    expect(runningCost(gas, c50, 2035)! - at0).toBeCloseTo(gas.emissionFactor! * 0.05 * J_PER_MWH, 9);
  });
});

describe('breakEvenCarbon', () => {
  it('returns a flat price at which the two LCOEs match', () => {
    const gas = src('gas');
    const nuclear = src('nuclear');
    const be = breakEvenCarbon(nuclear, gas, sys, BASE)!;
    expect(be * 1000).toBeGreaterThan(10);
    expect(be * 1000).toBeLessThan(40);
    const s = withCarbon(flatCarbon(be, 2035));
    expect(Math.abs(lcoe(nuclear, s, BASE, 2035)!.lcoe - lcoe(gas, s, BASE, 2035)!.lcoe)).toBeLessThan(1e-6);
  });

  it('is null when the source is already cheaper or the competitor emits nothing', () => {
    expect(breakEvenCarbon(src('gas'), src('nuclear'), sys, BASE)).toBeNull();
    expect(breakEvenCarbon(src('coal'), src('wind'), sys, BASE)).toBeNull();
    expect(breakEvenCarbon(src('solar'), src('gas'), sys, BASE)).toBeNull();
  });
});

describe('lcoeTable', () => {
  const outputs = sourceOutputs(catalog.sources);
  const rows = lcoeTable(baselineSupply, sys, BASE, outputs);
  const row = (k: string) => rows.find((r) => r.key === k)!;

  it('has one row per source, with no LCOE for storage and green hydrogen', () => {
    expect(rows.map((r) => r.key)).toEqual(baselineSupply.sources.map((s) => s.key));
    expect(row('storage').unavailable).toBe('noEnergy');
    expect(row('hydrogenGreen').unavailable).toBe('electricity');
    expect(row('gas').lcoe).toBeGreaterThan(0);
  });

  it('uses the later of the base year and earliestYear as the build year', () => {
    expect(row('nuclear').buildYear).toBe(src('nuclear').earliestYear);
    expect(row('gas').buildYear).toBe(BASE);
  });

  it('gives disabled nuclear a break-even price against gas, and none to the competitor itself', () => {
    expect(row('nuclear').enabled).toBe(false);
    expect(row('nuclear').breakEven).toBeGreaterThan(0);
    expect(row('gas').breakEven).toBe(0);
    expect(row('solar').breakEven).toBe(0);
    expect(row('coal').breakEven).toBeUndefined();
  });
});

describe('capital cost trend', () => {
  const pv = src('solar');

  it('capexAt follows the trend from the base year and stops at the floor', () => {
    const s = { capitalCost: 1, capexTrend: -0.05, capexFloor: 0.6 } as SupplySource;
    expect(capexAt(s, 2025, BASE)).toBe(1);
    expect(capexAt(s, 2020, BASE)).toBe(1); // no trend up to the base year
    expect(capexAt(s, 2030, BASE)).toBeCloseTo(0.95 ** 5, 12);
    expect(capexAt(s, 2050, BASE)).toBe(0.6); // 0.95^25 = 0.28, held at the floor
    expect(capexAt({ ...s, capexFloor: undefined }, 2050, BASE)).toBeCloseTo(0.95 ** 25, 12);
    expect(capexAt({ capitalCost: 2, capexTrend: 0.02 } as SupplySource, 2035, BASE)).toBeCloseTo(2 * 1.02 ** 10, 12);
    expect(capexAt({ capitalCost: 2, capexFloor: 0.5 } as SupplySource, 2040, BASE)).toBe(2); // a floor alone does nothing
    expect(capexAt({ capexTrend: -0.05 } as SupplySource, 2040, BASE)).toBe(0);
  });

  it('the catalogue gives PV, wind and batteries a falling cost, and gas and nuclear none', () => {
    for (const k of ['solar', 'solarAgro', 'solarRooftop', 'wind', 'storage']) {
      expect(src(k).capexTrend).toBeLessThan(0);
      expect(src(k).capexTrend).toBeGreaterThan(-0.1);
      expect(src(k).capexFloor).toBeGreaterThan(0);
    }
    expect(src('gas').capexTrend).toBeUndefined();
    expect(src('nuclear').capexTrend).toBeUndefined();
  });

  it('the LCOE uses the capex of the build year: only its capex part moves', () => {
    const early = lcoe(pv, sys, BASE, 2025)!;
    const late = lcoe(pv, sys, BASE, 2040)!;
    const factor = capexAt(pv, 2040, BASE) / pv.capitalCost!;
    expect(factor).toBeGreaterThanOrEqual(0.5);
    expect(factor).toBeLessThan(1);
    expect(late.parts.capex).toBeCloseTo(early.parts.capex * factor, 9);
    for (const k of ['fixed', 'variable', 'fuel', 'carbon'] as const) expect(late.parts[k]).toBeCloseTo(early.parts[k], 9);
    expect(late.lcoe).toBeLessThan(early.lcoe);
    const flat = { ...pv, capexTrend: 0 };
    expect(lcoe(flat, sys, BASE, 2040)!.lcoe).toBe(lcoe(flat, sys, BASE, 2025)!.lcoe);
  });

  it('lcoeTable builds each plant in the chosen year or its first possible year, whichever is later', () => {
    const outputs = sourceOutputs(catalog.sources);
    const at2040 = lcoeTable(baselineSupply, sys, BASE, outputs, 2040);
    const first = lcoeTable(baselineSupply, sys, BASE, outputs);
    const get = (rows: typeof at2040, k: string) => rows.find((r) => r.key === k)!;
    expect(get(at2040, 'solar').buildYear).toBe(2040);
    expect(get(first, 'solar').buildYear).toBe(BASE);
    expect(get(at2040, 'solar').lcoe!).toBeLessThan(get(first, 'solar').lcoe!);
    expect(get(at2040, 'nuclear').buildYear).toBe(Math.max(2040, src('nuclear').earliestYear!));
    expect(get(at2040, 'storage').unavailable).toBe('noEnergy');
  });
});
