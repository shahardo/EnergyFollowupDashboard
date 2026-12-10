import { describe, expect, it } from 'vitest';
import { fromGW as GW, fromTWh as TWh, toGW, toTWh } from './units';
import { baselineSupply, demandPresets, SUPPLY_PRESETS } from '../data/baseline';
import { defaultPlanParams as p, planPresets, withPlanParams } from '../data/scenarioPlan';
import type { ScenarioPlanParams, SupplyScenario } from '../schema';
import { linearShare } from './math';
import { retargetRule, ruleCapacity, rulesFromPlanParams } from './rules';
import { applyRule, fillGas, planSupply, refillGas } from './scenarioPlan';
import { computeDemandSeries } from './series';
import { computeSupply, interpolateCapacity } from './supply';
import { SECONDS_PER_YEAR } from './units';

/** The scenario-planning formulas as they were before the common rule (the reference the mapping must reproduce). */
const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const legacyRamp = (q: { start: number; rate: number; rampYears: number }, year: number) => {
  let w = 0;
  for (let y = q.start; y <= year; y++) w += q.rate * (q.rampYears > 0 ? smooth((y - q.start + 1) / q.rampYears) : 1);
  return w;
};
const legacyCapacity = (key: string, q: ScenarioPlanParams, year: number, base: number): number => {
  switch (key) {
    case 'solar':
      return q.solar.slope * Math.max(0, year - base);
    case 'solarRooftop':
    case 'solarAgro':
      return q[key].slope * Math.max(0, year - q[key].start + 1);
    case 'importElectricity': {
      const { start, step, stepYears, steps } = q.importElectricity!;
      const anchors = [{ year: start - 1, power: 0 }];
      for (let k = 0; k < steps; k++) anchors.push({ year: start + k * stepYears, power: step * (k + 1) });
      return interpolateCapacity(anchors, year);
    }
    default:
      return legacyRamp(q[key as 'geothermal' | 'fusion'], year);
  }
};

describe('common rule = the old per-group formulas', () => {
  const years2 = { baseYear: 2025, horizonYear: 2050 };
  for (const policy of SUPPLY_PRESETS) {
    it(`reproduces every power rule of the ${policy} policy within 1 W`, () => {
      const q = planPresets[policy];
      const rules = rulesFromPlanParams(q, years2);
      for (const key of ['solar', 'solarRooftop', 'solarAgro', 'importElectricity', 'geothermal', 'fusion']) {
        for (let y = 2025; y <= 2050; y++) {
          expect(Math.abs(ruleCapacity(rules[key]!, y) - legacyCapacity(key, q, y, 2025))).toBeLessThan(1);
        }
      }
    });
    it(`reproduces the fuel shares of the ${policy} policy`, () => {
      const q = planPresets[policy];
      const rules = rulesFromPlanParams(q, years2);
      for (let y = 2025; y <= 2050; y++) {
        const part = (r: { start: number; share: number }) => (y < r.start ? 0 : r.share * linearShare(y, r.start, 2050));
        expect(ruleCapacity(rules.importClean!, y)).toBeCloseTo(part(q.cleanFuels), 12);
        expect(ruleCapacity(rules.hydrogenImport!, y)).toBeCloseTo(part(q.hydrogen), 12);
      }
    });
  }
  it('lands the first import step exactly on `step` in the start year', () => {
    const r = rulesFromPlanParams(p, years2).importElectricity!;
    expect([2029, 2030, 2035, 2040, 2045, 2050].map((y) => toGW(ruleCapacity(r, y)))).toEqual([0, 1, 2, 3, 4, 4]);
  });
  it('ramps geothermal in, then builds at a steady rate', () => {
    const r = rulesFromPlanParams(p, years2).geothermal!;
    const end = p.geothermal.start + p.geothermal.rampYears;
    expect(ruleCapacity(r, 2034)).toBe(0);
    expect(ruleCapacity(r, 2035) - ruleCapacity(r, 2034)).toBeLessThan(p.geothermal.rate);
    expect(ruleCapacity(r, end) - ruleCapacity(r, end - 1)).toBeCloseTo(p.geothermal.rate);
  });
  it('only a rule-mode rule builds', () => {
    expect(ruleCapacity({ mode: 'points', start: 2030, initial: 1, rate: 1, rampYears: 0 }, 2040)).toBe(0);
    expect(ruleCapacity({ mode: 'rule', start: 2030, initial: 1, rate: 1, rampYears: 0, total: 3 }, 2040)).toBe(3);
  });
});

const demand = computeDemandSeries(demandPresets.medium);
const totals = demand.totals;
const years = demand.years;
const base: SupplyScenario = withPlanParams(baselineSupply, p);
const sum = (s: SupplyScenario, y: number, f: 'energy' | 'firmPower') =>
  computeSupply(s, [y]).reduce((a, x) => a + x[f], 0);

describe('rules on the supply scenario', () => {
  it('refillGas meets energy and peak every year', () => {
    const s = refillGas(base, totals);
    for (const t of totals) {
      expect(sum(s, t.year, 'energy')).toBeGreaterThanOrEqual(t.energy - TWh(1e-6));
      expect(sum(s, t.year, 'firmPower')).toBeGreaterThanOrEqual(t.peak - GW(1e-6));
    }
  });
  it('applyRule rewrites only that source (and gas), keeping other edits', () => {
    const edited: SupplyScenario = {
      ...base,
      sources: base.sources.map((s) =>
        s.key === 'wind' || s.key === 'solar' ? { ...s, capacity: [{ year: 2025, power: GW(4) }] } : s,
      ),
    };
    const geoRule = edited.sources.find((x) => x.key === 'geothermal')!.rule!;
    const withRate = withPlanParams(edited, { ...p, geothermal: { ...p.geothermal, rate: GW(1) } });
    const s = applyRule(withRate, 'geothermal', totals);
    const geo = s.sources.find((x) => x.key === 'geothermal')!;
    expect(geo.enabled).toBe(true);
    expect(toGW(interpolateCapacity(geo.capacity, 2050))).toBeCloseTo(
      toGW(ruleCapacity({ ...geoRule, rate: GW(1) }, 2050)),
      1,
    );
    expect(s.sources.find((x) => x.key === 'wind')!.capacity).toEqual([{ year: 2025, power: GW(4) }]);
    expect(s.sources.find((x) => x.key === 'solar')).toEqual(edited.sources.find((x) => x.key === 'solar'));
  });
});

describe('planSupply (display)', () => {
  const fuels = years.map((year) => ({ year, fuels: TWh(100), gas: TWh(20) }));
  it('stacks rule sources first and gas last, and never goes above demand', () => {
    const big = applyRule(withPlanParams(base, { ...p, solar: { ...p.solar, slope: GW(6) } }), 'solar', totals);
    const r = planSupply(big, years, totals, fuels);
    expect(r.electricKeys[0]).toBe('solar');
    expect(r.electricKeys.at(-1)).toBe('gas');
    for (const t of totals) {
      const pts = r.electric.filter((x) => x.year === t.year);
      expect(pts.reduce((a, x) => a + x.energy, 0)).toBeLessThanOrEqual(t.energy + TWh(1e-6));
      expect(pts.reduce((a, x) => a + x.firmPower, 0)).toBeLessThanOrEqual(t.peak + GW(1e-6));
    }
  });
  it('cuts a surplus from every source in proportion', () => {
    const big = applyRule(withPlanParams(base, { ...p, solar: { ...p.solar, slope: GW(6) } }), 'solar', totals);
    const raw = computeSupply(big, years);
    const r = planSupply(big, years, totals, fuels);
    let cut = 0;
    for (const t of totals) {
      const pts = r.electric.filter((x) => x.year === t.year);
      const total = raw.filter((x) => x.year === t.year).reduce((a, x) => a + x.energy, 0);
      if (total <= t.energy) {
        for (const x of pts) expect(x.energy).toBeCloseTo(raw.find((q) => q.year === t.year && q.source === x.source)!.energy, 3);
        continue;
      }
      cut += 1;
      const k = t.energy / total;
      for (const x of pts) {
        const q = raw.find((y) => y.year === t.year && y.source === x.source)!;
        expect(x.energy).toBeCloseTo(q.energy * k, 3);
      }
    }
    expect(cut).toBeGreaterThan(0);
  });
  it('splits fuels by the mix and supplies direct gas', () => {
    const r = planSupply(base, years, totals, fuels);
    const y = r.fuels.filter((x) => x.year === 2050);
    expect(toTWh(y.find((x) => x.source === 'importClean')!.energy)).toBeCloseTo(20);
    expect(y.find((x) => x.source === 'gasDirect')!.energy).toBe(TWh(20));
  });
  it('supplies all fuels from the fossil import when the fuel sources have no rule', () => {
    const bare: SupplyScenario = {
      ...base,
      sources: base.sources.map((s) => (s.key === 'importClean' || s.key === 'hydrogenImport' ? { ...s, rule: undefined } : s)),
    };
    const y = planSupply(bare, years, totals, fuels).fuels.filter((x) => x.year === 2050);
    expect(y.find((x) => x.source === 'importClean')!.energy).toBe(0);
    expect(y.find((x) => x.source === 'hydrogenImport')!.energy).toBe(0);
    expect(toTWh(y.find((x) => x.source === 'importFossil')!.energy)).toBeCloseTo(100);
  });
});

describe('gas filler with a build rate', () => {
  const gasOnly = (rate: number | undefined): SupplyScenario => ({
    ...baselineSupply,
    sources: baselineSupply.sources
      .filter((s) => s.key === 'gas')
      .map((s) => ({ ...s, maxBuildRate: rate, capacity: [{ year: 2025, power: GW(10) }] })),
  });
  /** Demand that needs exactly `gw[i]` GW of gas in year 2025 + i (no peak need). */
  const need = (gw: number[]) =>
    gw.map((g, i) => ({ year: 2025 + i, energy: GW(g) * 0.55 * SECONDS_PER_YEAR, peak: 0 }));
  const curve = (s: SupplyScenario) => s.sources[0]!.capacity.map((c) => toGW(c.power));
  const opts = { historyUntil: 2026 };

  it('without a rate it follows the need', () => {
    const { scenario, shortfall } = fillGas(gasOnly(undefined), need([10, 10, 14, 20]), opts);
    expect(curve(scenario)).toEqual([10, 10, 14, 20]);
    expect(shortfall).toEqual([]);
  });
  it('builds early for a later need and never rises faster than the rate', () => {
    const { scenario, shortfall } = fillGas(gasOnly(GW(1.5)), need([10, 10, 10, 10, 13]), opts);
    expect(curve(scenario)).toEqual([10, 10, 10, 11.5, 13]);
    expect(shortfall).toEqual([]);
    const c = curve(scenario);
    for (let i = 1; i < c.length; i++) expect(c[i]! - c[i - 1]!).toBeLessThanOrEqual(1.5 + 1e-9);
  });
  it('lets the gas fall at once', () => {
    const { scenario, shortfall } = fillGas(gasOnly(GW(1.5)), need([10, 10, 11, 4, 4]), opts);
    expect(curve(scenario)).toEqual([10, 10, 11, 4, 4]);
    expect(shortfall).toEqual([]);
  });
  it('leaves the history years at their need', () => {
    const { scenario } = fillGas(gasOnly(GW(1)), need([10, 15, 15, 15]), opts);
    expect(curve(scenario)[1]).toBe(15);
  });
  it('reports the years the rate leaves short', () => {
    const { scenario, shortfall } = fillGas(gasOnly(GW(1)), need([10, 10, 14, 14]), opts);
    expect(curve(scenario)).toEqual([10, 10, 11, 12]);
    expect(shortfall.map((x) => [x.year, toGW(x.power)])).toEqual([
      [2027, 3],
      [2028, 2],
    ]);
  });
  it('refillGas is the scenario of fillGas', () => {
    expect(refillGas(gasOnly(GW(1)), need([10, 10, 14, 14]), opts)).toEqual(
      fillGas(gasOnly(GW(1)), need([10, 10, 14, 14]), opts).scenario,
    );
  });
});

describe('gas filler with zero credit or zero capacity factor', () => {
  const gasWith = (over: { capacityFactor?: number; capacityCredit?: number; maxBuildRate?: number }): SupplyScenario => ({
    ...baselineSupply,
    sources: baselineSupply.sources
      .filter((s) => s.key === 'gas')
      .map((s) => ({
        ...s,
        capacityFactor: 0.55,
        capacityCredit: 0.9,
        maxBuildRate: undefined,
        ...over,
        capacity: [{ year: 2025, power: GW(10) }],
      })),
  });
  /** Demand years from 2025: `gw` GW of gas at CF 0.55 for the energy, and a peak of `peak` GW (W in the result). */
  const demandOf = (rows: { gw?: number; peak?: number }[]) =>
    rows.map((r, i) => ({ year: 2025 + i, energy: GW(r.gw ?? 0) * 0.55 * SECONDS_PER_YEAR, peak: GW(r.peak ?? 0) }));
  const curve = (s: SupplyScenario) => s.sources[0]!.capacity.map((c) => toGW(c.power));
  const opts = { historyUntil: 2026 };

  it('credit 0 with a peak gap: the gas covers the energy only, and the peak is a shortfall (not millions of GW)', () => {
    const { scenario, shortfall } = fillGas(gasWith({ capacityCredit: 0 }), demandOf([{ gw: 3, peak: 5 }]), opts);
    expect(curve(scenario)).toEqual([3]);
    expect(shortfall.map((x) => [x.year, toGW(x.power)])).toEqual([[2025, 5]]);
  });
  it('capacity factor 0 with an energy gap: the gas covers the peak only, and the energy is a shortfall', () => {
    const { scenario, shortfall } = fillGas(gasWith({ capacityFactor: 0 }), demandOf([{ gw: 4, peak: 2 }]), opts);
    expect(curve(scenario)).toEqual([2.23]); // 2 GW of peak at credit 0.9, rounded up to 0.01 GW
    expect(shortfall.map((x) => [x.year, toGW(x.power)])).toEqual([[2025, 2.2]]); // 4 GW at CF 0.55, per year-second
  });
  it('both zero: the gas stays at 0 and every year with a need is a shortfall', () => {
    const { scenario, shortfall } = fillGas(
      gasWith({ capacityFactor: 0, capacityCredit: 0 }),
      demandOf([{ gw: 2, peak: 1 }, {}, { gw: 3 }]),
      opts,
    );
    expect(curve(scenario).every((g) => g === 0)).toBe(true); // (also true for -0, which roundUpPower gives for 0)
    expect(shortfall.map((x) => x.year)).toEqual([2025, 2027]);
  });
  it('credit 0 but no peak gap: no shortfall, the energy need as before', () => {
    const { scenario, shortfall } = fillGas(gasWith({ capacityCredit: 0 }), demandOf([{ gw: 6 }, { gw: 7 }]), opts);
    expect(curve(scenario)).toEqual([6, 7]);
    expect(shortfall).toEqual([]);
  });
  it('with a build rate a year short for both reasons is listed once, with the larger gap', () => {
    const { shortfall } = fillGas(
      gasWith({ capacityCredit: 0, maxBuildRate: GW(1) }),
      demandOf([{ gw: 10 }, { gw: 10 }, { gw: 14, peak: 0.5 }, { gw: 14 }]),
      opts,
    );
    const years = shortfall.map((x) => x.year);
    expect(years).toEqual([...new Set(years)].sort());
    expect(years).toContain(2027); // rate shortfall and the unservable peak
    expect(toGW(shortfall.find((x) => x.year === 2027)!.power)).toBe(3);
  });
  it('normal values give the same result as before', () => {
    const { scenario, shortfall } = fillGas(gasWith({}), demandOf([{ gw: 10 }, { gw: 14 }, { gw: 20 }]), opts);
    expect(curve(scenario)).toEqual([10, 14, 20]);
    expect(shortfall).toEqual([]);
  });
});

describe('retargetRule (the main slider of a rule channel)', () => {
  const rules = rulesFromPlanParams(p, { baseYear: 2025, horizonYear: 2050 });
  const target = 2050;
  for (const key of ['solar', 'solarRooftop', 'importElectricity', 'geothermal', 'fusion']) {
    it(`${key}: lands on the target at the horizon and keeps its shape`, () => {
      const rule = rules[key]!;
      const built = ruleCapacity(rule, target);
      const next = retargetRule(rule, target, built * 1.5);
      expect(ruleCapacity(next, target)).toBeCloseTo(built * 1.5, 3);
      // Every earlier year scales by the same factor, and the start year and ramp stay.
      expect(ruleCapacity(next, 2040)).toBeCloseTo(ruleCapacity(rule, 2040) * 1.5, 3);
      expect(next.start).toBe(rule!.start);
      expect(next.rampYears).toBe(rule!.rampYears);
    });
  }

  it('takes the rate from the target when the rule has built nothing', () => {
    const idle = { ...rules.solar!, rate: 0 };
    const next = retargetRule(idle, target, GW(10));
    expect(ruleCapacity(next, target)).toBeCloseTo(GW(10), 3);
  });
});
