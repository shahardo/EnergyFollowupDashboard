import { describe, expect, it } from 'vitest';
import { END_USE_CARRIERS, endUseDefaults, endUseValue, withEndUse } from './endUse';

describe('end-use defaults', () => {
  it('exist only for sectors whose carrier mix the model chooses', () => {
    for (const k of ['heatCoolResidential', 'heatCoolCommercial', 'industrialHeat', 'transport']) {
      const d = endUseDefaults(k);
      expect(d, k).toBeDefined();
      for (const c of END_USE_CARRIERS) expect(d![c].efficiency, `${k}.${c}`).toBeGreaterThan(0);
    }
    for (const k of ['residential', 'ai', 'water', 'unknown']) expect(endUseDefaults(k), k).toBeUndefined();
  });
  it('are the values of energySystem.json (heat pump vs boiler: fuels 0.3)', () => {
    expect(endUseDefaults('heatCoolResidential')!.fuels.efficiency).toBe(0.3);
  });
});

describe('withEndUse', () => {
  it('sets one field and keeps the others', () => {
    const a = withEndUse(undefined, 'gas', 'efficiency', 0.5);
    expect(a).toEqual({ gas: { efficiency: 0.5 } });
    expect(withEndUse(a, 'gas', 'operatingLife', 10)).toEqual({ gas: { efficiency: 0.5, operatingLife: 10 } });
    expect(withEndUse(a, 'fuels', 'efficiency', 0.4)).toEqual({ gas: { efficiency: 0.5 }, fuels: { efficiency: 0.4 } });
  });
  it('drops an emptied carrier and an empty endUse, so clearing returns to the defaults', () => {
    const a = withEndUse({ gas: { efficiency: 0.5 }, fuels: { efficiency: 0.4 } }, 'gas', 'efficiency', undefined);
    expect(a).toEqual({ fuels: { efficiency: 0.4 } });
    expect(withEndUse(a, 'fuels', 'efficiency', undefined)).toBeUndefined();
  });
  it('keeps typed values in range', () => {
    expect(endUseValue('efficiency', 0)).toBeGreaterThan(0);
    expect(endUseValue('capacityFactor', 3)).toBe(1);
    expect(endUseValue('operatingLife', 0.2)).toBe(1);
    expect(endUseValue('capitalCost', -5)).toBe(0);
  });
});
