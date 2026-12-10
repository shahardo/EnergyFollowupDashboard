import { describe, expect, it } from 'vitest';
import { demandPresets, supplyPresets } from '../data/baseline';
import { DemandScenarioSchema } from '../schema';
import { seriesAt, peakFromEnergy } from './demand';
import { factorOf, sourceGasVolume, sourcePrimaryEnergy } from './fuel';
import { lcoe, runningCost } from './lcoe';
import { pchip, roundEditedPower, roundPower, roundUpPower } from './math';
import { idealSupply } from './priority';
import { centeredRange } from './sliderRange';
import { scaleCapacityFrom, setAnchorSmooth } from './supply';
import { defaultLcoeSystem } from '../data/lcoeSystem';
import { defaultMaxPower, defaultWeights } from '../data/trilemma';
import { fromGW as GW, fromMW as MW } from './units';

describe('rounding never gives -0', () => {
  it('roundUpPower / roundPower of 0 and of a small negative are +0', () => {
    for (const v of [0, -1, -0.4]) {
      expect(Object.is(roundUpPower(v), -0)).toBe(false);
      expect(Object.is(roundPower(v), -0)).toBe(false);
      expect(Object.is(roundEditedPower(v), -0)).toBe(false);
    }
  });
});

describe('MW-scale sources keep their size when edited', () => {
  it('roundEditedPower keeps 1 MW under 0.1 GW and 0.01 GW above', () => {
    expect(roundEditedPower(MW(7))).toBeCloseTo(MW(7), 6);
    expect(roundEditedPower(MW(4))).toBeCloseTo(MW(4), 6);
    expect(roundEditedPower(GW(1.234))).toBeCloseTo(GW(1.23), 6);
  });
  it('scaling 3 / 4 / 6 MW by 4 gives 12 / 16 / 24 MW, not 10 / 20 / 20', () => {
    const pts = [
      { year: 2025, power: MW(3) },
      { year: 2030, power: MW(4) },
      { year: 2050, power: MW(6) },
    ];
    const out = scaleCapacityFrom(pts, 2030, 2050, MW(24));
    expect(out.map((p) => Math.round(p.power / 1e6))).toEqual([3, 16, 24]);
  });
});

describe('empty and invalid inputs', () => {
  it('setAnchorSmooth with no visible years only sets the edited year', () => {
    const pts = [
      { year: 2025, power: GW(1) },
      { year: 2030, power: GW(2) },
      { year: 2040, power: GW(3) },
    ];
    expect(setAnchorSmooth(pts, [], 2030, GW(5))).toEqual([
      { year: 2025, power: GW(1) },
      { year: 2030, power: GW(5) },
      { year: 2040, power: GW(3) },
    ]);
  });

  it('seriesAt of an empty series is 0', () => {
    expect(seriesAt([], 2030, 'electricity')).toBe(0);
  });

  it('an unsorted demand series is refused by the schema', () => {
    const base = structuredClone(demandPresets.medium);
    const sector = base.sectors.find((s) => s.series);
    expect(sector).toBeDefined();
    sector!.series = [...sector!.series!].reverse();
    expect(DemandScenarioSchema.safeParse(base).success).toBe(false);
    expect(DemandScenarioSchema.safeParse(demandPresets.medium).success).toBe(true);
  });

  it('a growth rate of -100% or less is refused by the schema', () => {
    const bad = structuredClone(demandPresets.medium);
    bad.sectors[0]!.growthRate = -1.5;
    expect(DemandScenarioSchema.safeParse(bad).success).toBe(false);
  });

  it('pchip ignores non-finite points and a non-finite x gives 0', () => {
    expect(pchip([2025, 2030, 2040], [0, Number.NaN, 10], 2035)).toBeCloseTo(20 / 3); // the line through the two finite points
    expect(pchip([2025, 2030], [1, 2], Number.NaN)).toBe(0);
    expect(pchip([Number.NaN], [1], 2030)).toBe(0);
  });

  it('centeredRange of a NaN base is the range around 0', () => {
    const r = centeredRange(Number.NaN, 3);
    expect(Number.isFinite(r.min) && Number.isFinite(r.max)).toBe(true);
    expect(r).toEqual(centeredRange(0, 3));
  });
});

describe('zero divisors give a defined value in the engines', () => {
  it('a load factor of 0 gives a peak of 0 (not Infinity)', () => {
    expect(peakFromEnergy(1e18, 0)).toBe(0);
    expect(peakFromEnergy(1e18, -1)).toBe(0);
  });

  it('an efficiency of 0 gives no primary energy and no gas volume', () => {
    const f = { ...factorOf('gas'), efficiency: 0 };
    expect(sourcePrimaryEnergy(f, 1e15)).toBe(0);
    expect(sourceGasVolume(f, 1e15)).toBe(0);
  });

  it('a fuel-burning source with efficiency 0 has no LCOE and no fuel cost in its running cost', () => {
    const gas = { ...supplyPresets.medium.declared.sources.find((s) => s.key === 'gas')!, efficiency: 0 };
    const sys = defaultLcoeSystem(2025);
    expect(lcoe(gas, sys, 2025)).toBeNull();
    expect(Number.isFinite(runningCost(gas, sys, 2030) ?? 0)).toBe(true);
  });
});

describe('idealSupply with an empty demand', () => {
  it('starts from the first capacity year instead of the clock', () => {
    const scenario = supplyPresets.medium.declared;
    const res = idealSupply([], scenario, () => ({ security: 5, affordability: 5, sustainability: 5, feasibility: 0.5 }), {
      weights: defaultWeights,
      minFeasibility: 0.2,
      retireBelow: 0,
      retireByYear: 0,
      maxPower: defaultMaxPower,
    });
    expect(res.shortfall).toEqual([]);
  });
});
