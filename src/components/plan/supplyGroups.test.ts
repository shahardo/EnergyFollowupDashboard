import { describe, expect, it } from 'vitest';
import { baselineSupply } from '../../data/baseline';
import { he } from '../../i18n/he';
import { isFuelBand } from '../../model/carriers';
import { supplyGroupKeys, supplyStack } from './supplyGroups';

describe('supplyGroupKeys', () => {
  it('lists the categories with more than one source', () => {
    const keys = supplyGroupKeys(baselineSupply.sources, 'sources');
    expect(keys).toEqual(['cat:gas', 'cat:solar', 'cat:storage', 'cat:hydrogen', 'cat:fuels', 'cat:other']);
    expect(supplyGroupKeys(baselineSupply.sources, 'carriers')).toEqual(['scarrier:electricity', ...keys]);
  });
});

describe('supplyStack', () => {
  const leaf = (key: string, v: number) => ({ key, name: key, values: [v, v] });
  const electric = [leaf('gas', 3), leaf('wind', 1)];
  const fuels = [leaf('importClean', 1), leaf('importFossil', 2)];
  const gas = [leaf('gasDirect', 4)];

  it('stacks the three carriers in the carriers view, collapsed', () => {
    const bands = supplyStack('carriers', electric, fuels, gas, 'גז ישיר', new Set());
    expect(bands.map((b) => b.name)).toEqual([he.groups.supplyCarriers.electricity, he.groups.supplyCarriers.fuels, he.groups.supplyCarriers.gas]);
    expect(bands.map((b) => b.values[0])).toEqual([4, 3, 4]);
  });

  it('stacks categories, the fuels and the direct gas in the sources view; an expanded group opens', () => {
    const closed = supplyStack('sources', electric, fuels, gas, 'גז ישיר', new Set());
    expect(closed.map((b) => b.values[0])).toEqual([3, 1, 3, 4]);
    expect(closed.at(-1)?.name).toBe('גז ישיר');
    const open = supplyStack('sources', electric, fuels, gas, 'גז ישיר', new Set(['scarrier:fuels']));
    expect(open.map((b) => b.values[0])).toEqual([3, 1, 1, 2, 4]);
    expect(open.map((b) => b.name)).toContain('importClean');
  });
});

describe('isFuelBand', () => {
  it('is true for the three fuel bands only', () => {
    expect(['importClean', 'hydrogenImport', 'importFossil'].every(isFuelBand)).toBe(true);
    expect(isFuelBand('gas') || isFuelBand('gasDirect')).toBe(false);
  });
});
