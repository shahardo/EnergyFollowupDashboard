import { describe, expect, it } from 'vitest';
import { fromGW as GW, fromTWh as TWh } from '../model/units';
import { demandTotals, projectDemand } from '../model/demand';
import { computeGap } from '../model/gap';
import { applyMeasures, netTotals } from '../model/measures';
import { POWER_STEP } from '../model/math';
import { POWER_RULE_KEYS } from '../model/rules';
import { fillGas, ruleCurveOf } from '../model/scenarioPlan';
import { computeSupply, interpolateCapacity } from '../model/supply';
import { toGW } from '../model/units';
import { yearRange } from '../model/years';
import type { DemandPreset, SupplyPreset, SupplyScenario } from '../schema';
import { DEMAND_PRESETS, SUPPLY_PRESETS, demandPresets, supplyPresets } from './baseline';
import { HISTORY_UNTIL } from './history';
import { upgradeDemand } from './upgradeDemand';
import { upgradeSupply } from './upgradeSupply';

/** Whether a rule channel's stored curve is what its rule gives (within 0.01 GW), so it was not edited by hand. */
const curveFollowsRule = (s: SupplyScenario, key: string): boolean => {
  const src = s.sources.find((x) => x.key === key);
  if (src?.rule?.mode !== 'rule') return true;
  return ruleCurveOf(s, key, 2025, 2050).every(
    (c) => Math.abs(interpolateCapacity(src.capacity, c.year) - c.power) <= 1.1 * POWER_STEP,
  );
};

const net = (p: DemandPreset) => {
  const s = demandPresets[p];
  return netTotals(applyMeasures(demandTotals(projectDemand(s)), s.measures, s.baseYear, s.horizonYear));
};
const gapFor = (d: DemandPreset, p: SupplyPreset) => {
  const s = supplyPresets[d][p];
  const dem = demandPresets[d];
  return computeGap(net(d), computeSupply(s, yearRange(dem.baseYear, dem.horizonYear)), s);
};

describe('scenario presets', () => {
  it('each preset carries its own keys and has the full sector / source list', () => {
    for (const d of DEMAND_PRESETS) {
      expect(demandPresets[d].preset).toBe(d);
      expect(upgradeDemand(demandPresets[d])).toBe(demandPresets[d]);
      for (const p of SUPPLY_PRESETS) {
        const s = supplyPresets[d][p];
        expect(s.preset).toBe(p);
        expect(s.demandPreset).toBe(d);
        expect(upgradeSupply(s)).toBe(s);
      }
    }
  });
  it('demand grows from low to high', () => {
    const at2050 = (p: DemandPreset) => net(p).at(-1)!.energy;
    expect(at2050('low')).toBeLessThan(at2050('medium'));
    expect(at2050('medium')).toBeLessThan(at2050('high'));
  });
  it('every supply preset meets its demand (energy and peak) in every year', () => {
    for (const d of DEMAND_PRESETS) {
      for (const p of SUPPLY_PRESETS) {
        for (const g of gapFor(d, p)) {
          expect(g.gapEnergy, `${d}/${p} energy ${g.year}`).toBeLessThan(TWh(1e-6));
          expect(g.peakGap, `${d}/${p} peak ${g.year}`).toBeLessThan(GW(1e-6));
        }
      }
    }
  });
  it('the gas never rises faster than its maxBuildRate after the history years, and nothing falls short', () => {
    for (const d of DEMAND_PRESETS) {
      const totals = netTotals(
        applyMeasures(demandTotals(projectDemand(demandPresets[d])), demandPresets[d].measures, 2025, 2050),
      );
      for (const p of SUPPLY_PRESETS) {
        const s = supplyPresets[d][p];
        const gas = s.sources.find((x) => x.key === 'gas')!;
        expect(gas.maxBuildRate, `${d}/${p}`).toBeGreaterThan(0);
        const curve = yearRange(2025, 2050).map((y) => interpolateCapacity(gas.capacity, y));
        for (let i = 1; i < curve.length; i++) {
          if (2025 + i > HISTORY_UNTIL) {
            expect(toGW(curve[i]! - curve[i - 1]!), `${d}/${p} ${2025 + i}`).toBeLessThanOrEqual(toGW(gas.maxBuildRate!) + 1e-9);
          }
        }
        expect(fillGas(s, totals, { historyUntil: HISTORY_UNTIL }).shortfall, `${d}/${p}`).toEqual([]);
      }
    }
  });
  it('every rule channel of a preset is on its rule (the stored curve is what the rule gives)', () => {
    for (const d of DEMAND_PRESETS)
      for (const p of SUPPLY_PRESETS)
        for (const k of POWER_RULE_KEYS) expect(curveFollowsRule(supplyPresets[d][p], k), `${d}/${p}/${k}`).toBe(true);
  });
  it('the demand-limited gas of an unedited preset is its stored gas (toggling the mode changes no band)', () => {
    for (const d of DEMAND_PRESETS)
      for (const p of SUPPLY_PRESETS) {
        const s = supplyPresets[d][p];
        const filled = fillGas(s, net(d), { historyUntil: HISTORY_UNTIL }).scenario;
        const power = (x: typeof s) => yearRange(2025, 2050).map((y) => interpolateCapacity(x.sources.find((q) => q.key === 'gas')!.capacity, y));
        const a = power(filled);
        const b = power(s);
        a.forEach((v, i) => expect(Math.abs(v - b[i]!), `${d}/${p} ${2025 + i}`).toBeLessThan(1));
      }
  });
  it('no preset goes over a source maxPower', () => {
    for (const d of DEMAND_PRESETS)
      for (const p of SUPPLY_PRESETS)
        for (const s of supplyPresets[d][p].sources)
          if (s.maxPower !== undefined) for (const c of s.capacity) expect(c.power).toBeLessThanOrEqual(s.maxPower + 1);
  });
  it('for every demand, the 2050 renewable share rises from reference to declared to tested', () => {
    for (const d of DEMAND_PRESETS) {
      const share = (p: SupplyPreset) => gapFor(d, p).at(-1)!.renewableShare;
      expect(share('reference')).toBeLessThan(share('declared'));
      expect(share('declared')).toBeLessThan(share('tested'));
    }
  });
});
