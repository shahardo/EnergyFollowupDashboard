import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { demandPresets, supplyPresets } from '../data/baseline';
import { useDemandStore } from './demandStore';
import { linkStores } from './linkStores';
import { useSupplyStore } from './supplyStore';

const supply = () => useSupplyStore.getState();
const demand = () => useDemandStore.getState();

/** The stored slot and the `scenario` copy must always be the same object. */
const expectInvariant = () => {
  const s = supply();
  expect(s.scenario).toBe(s.scenarios[s.demandPreset][s.active]);
};

describe('importing supplyStore alone', () => {
  it('does not follow the demand store until linkStores() is called', () => {
    demand().select('medium');
    demand().select('high');
    expect(supply().demandPreset).not.toBe('high');
    demand().select('medium');
  });
});

describe('linkStores', () => {
  let unlink: () => void;
  beforeEach(() => {
    unlink = linkStores();
    demand().select('medium');
    supply().select('declared');
  });
  afterEach(() => unlink());

  it('makes the supply store follow the demand store', () => {
    demand().select('low');
    expect(supply().demandPreset).toBe('low');
    expectInvariant();
  });

  it('is idempotent: a second call does not subscribe twice', () => {
    const again = linkStores();
    let changes = 0;
    const off = useSupplyStore.subscribe(() => changes++);
    demand().select('high');
    off();
    again();
    expect(changes).toBe(1);
  });

  it('stops following once unlinked', () => {
    unlink();
    demand().select('high');
    expect(supply().demandPreset).toBe('medium');
    unlink = linkStores();
  });

  it('syncs once at link time, so a hydrated demand preset reaches the supply store', () => {
    unlink();
    demand().select('high');
    expect(supply().demandPreset).toBe('medium');
    unlink = linkStores();
    expect(supply().demandPreset).toBe('high');
  });

  it('setScenario writes the demand preset once, with no re-entry into the supply store', () => {
    const file = { ...supplyPresets.high.tested, demandPreset: 'high' as const, preset: 'tested' as const };
    let changes = 0;
    const off = useSupplyStore.subscribe(() => changes++);
    supply().setScenario(file);
    off();
    expect(changes).toBe(1);
    expect(demand().active).toBe('high');
    expect(supply().demandPreset).toBe('high');
    expect(supply().active).toBe('tested');
    expectInvariant();
  });

  it('keeps scenario === scenarios[demandPreset][active] after every action', () => {
    supply().updateSource('solar', { enabled: false });
    expectInvariant();
    supply().select('tested');
    expectInvariant();
    supply().rename('x');
    expectInvariant();
    supply().reset();
    expectInvariant();
    expect(supply().scenario).toEqual(supplyPresets.medium.tested);
    demand().select('low');
    expectInvariant();
    supply().setDemandPreset('high');
    expectInvariant();
    supply().setScenario({ ...supplyPresets.low.reference, demandPreset: 'low', preset: 'reference' });
    expectInvariant();
    expect(demandPresets.low.preset).toBe('low');
  });
});
