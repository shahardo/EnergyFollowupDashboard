import { describe, expect, it } from 'vitest';
import { fromGW as GW } from '../model/units';
import type { SupplyScenario } from '../schema';
import { baselineSupply } from './baseline';
import { planPresets, withPlanParams } from './scenarioPlan';
import { upgradeSupply } from './upgradeSupply';

const old: SupplyScenario = {
  id: 'o',
  name: 'old',
  fillPriority: ['solar', 'import'],
  sources: [
    {
      key: 'solar',
      label: 'סולארי',
      enabled: true,
      renewable: true,
      capacity: [{ year: 2025, power: GW(9) }],
      capacityFactor: 0.2,
      capacityCredit: 0.05,
    },
    {
      key: 'import',
      label: 'יבוא',
      enabled: true,
      renewable: false,
      capacity: [{ year: 2025, power: GW(3) }],
      capacityFactor: 0.6,
      capacityCredit: 0.7,
    },
    {
      key: 'mine',
      label: 'שלי',
      enabled: true,
      renewable: false,
      capacity: [{ year: 2025, power: GW(1) }],
      capacityFactor: 0.5,
      capacityCredit: 0.5,
    },
  ],
};

describe('upgradeSupply', () => {
  it('leaves the current baseline unchanged', () => {
    expect(upgradeSupply(baselineSupply)).toBe(baselineSupply);
  });
  it('turns the legacy import into electricity import, keeping its values', () => {
    const up = upgradeSupply(old);
    const imp = up.sources.find((s) => s.key === 'importElectricity')!;
    expect(imp.capacity).toEqual([{ year: 2025, power: GW(3) }]);
    expect(imp.enabled).toBe(true);
    expect(up.sources.some((s) => s.key === 'import')).toBe(false);
    expect(up.fillPriority).toEqual(['solar', 'importElectricity']);
  });
  it('adds missing baseline sources in baseline order, keeps edited and unknown ones', () => {
    const up = upgradeSupply(old);
    const known = up.sources.filter((s) => s.key !== 'mine').map((s) => s.key);
    expect(known).toEqual(baselineSupply.sources.map((s) => s.key));
    expect(up.sources.find((s) => s.key === 'solar')!.capacity[0]!.power).toBe(GW(9));
    expect(up.sources[up.sources.length - 1]!.key).toBe('mine');
    expect(upgradeSupply(up)).toBe(up);
  });
});

describe('upgradeSupply: scenario-planning fields', () => {
  it('adds agro-PV and the rule params to a scenario saved before them', () => {
    const { planParams: _p, ...rest } = baselineSupply;
    void _p;
    const old = { ...rest, sources: baselineSupply.sources.filter((s) => s.key !== 'solarAgro') };
    const up = upgradeSupply(old);
    expect(up.sources.map((s) => s.key)).toEqual(baselineSupply.sources.map((s) => s.key));
    expect(up.planParams).toBeUndefined();
    expect(up.sources.map((s) => s.rule)).toEqual(baselineSupply.sources.map((s) => s.rule));
  });
  it('drops the removed 30% / 40% panel sources, with their fill-priority entries', () => {
    const panel = { ...baselineSupply.sources.find((s) => s.key === 'solarAgro')! };
    const legacy = {
      ...baselineSupply,
      fillPriority: ['solar30', ...baselineSupply.fillPriority, 'solar40'],
      sources: [...baselineSupply.sources, { ...panel, key: 'solar30' }, { ...panel, key: 'solar40' }],
    };
    const up = upgradeSupply(legacy);
    expect(up.sources.map((s) => s.key)).toEqual(baselineSupply.sources.map((s) => s.key));
    expect(up.fillPriority).toEqual(baselineSupply.fillPriority);
  });
  it('gives a scenario with only some rules the missing ones from the preset, explicitly', () => {
    const partial = {
      ...baselineSupply,
      sources: baselineSupply.sources.map((s) => {
        if (s.key === 'importClean' || s.key === 'fusion') return { ...s, rule: undefined };
        // an edited rule is kept as it is
        return s.key === 'solar' ? { ...s, rule: { ...s.rule!, rate: s.rule!.rate * 2 } } : s;
      }),
    };
    const up = upgradeSupply(partial);
    const rule = (k: string) => up.sources.find((s) => s.key === k)!.rule;
    expect(rule('importClean')).toEqual(baselineSupply.sources.find((s) => s.key === 'importClean')!.rule);
    expect(rule('fusion')).toEqual(baselineSupply.sources.find((s) => s.key === 'fusion')!.rule);
    expect(rule('solar')!.rate).toBe(baselineSupply.sources.find((s) => s.key === 'solar')!.rule!.rate * 2);
    expect(upgradeSupply(up)).toBe(up);
  });
  it('converts a legacy planParams into per-source rules and drops it', () => {
    const legacy = { ...baselineSupply, planParams: planPresets.tested };
    const up = upgradeSupply({
      ...legacy,
      sources: legacy.sources.map(({ rule: _r, ...s }) => {
        void _r;
        return s;
      }),
    });
    expect(up.planParams).toBeUndefined();
    expect(up.sources.map((s) => [s.key, s.rule])).toEqual(
      withPlanParams(baselineSupply, planPresets.tested).sources.map((s) => [s.key, s.rule]),
    );
    expect(up.sources.find((s) => s.key === 'gas')!.rule!.mode).toBe('residual');
    expect(upgradeSupply(up)).toBe(up);
  });
});

describe('upgradeSupply: economics', () => {
  it('fills the missing economic fields of a source (a file from v1) from the baseline, keeping its own values', () => {
    const solar = baselineSupply.sources.find((s) => s.key === 'solar')!;
    const bare = { ...old.sources[0]!, capitalCost: 9 };
    const up = upgradeSupply({ ...old, sources: [bare] }).sources.find((s) => s.key === 'solar')!;
    expect(up.capitalCost).toBe(9);
    expect(up.operatingLife).toBe(solar.operatingLife);
    expect(up.emissionFactor).toBe(solar.emissionFactor);
    expect(up.profile).toBe('solar');
    expect(up.capacity).toEqual(bare.capacity);
  });
});
