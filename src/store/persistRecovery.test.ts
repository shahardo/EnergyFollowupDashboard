import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { demandPresets, supplyPresets } from '../data/baseline';
import { ProjectSchema, SupplySourceSchema, TrilemmaScoreSchema } from '../schema';
import { repairDemandScenario } from './demandStore';
import { backupRaw, repairKeyed, repairList, repairObject, takeRepaired, markRepaired } from './persistRecovery';
import { mergePriority, usePriorityStore } from './priorityStore';
import { sanitizeSourcePatch } from './sourcePatch';
import { repairSupplyScenario, useSupplyStore } from './supplyStore';

const baseSupply = supplyPresets.medium.declared;
const clone = <T>(x: T): T => structuredClone(x);

let storage: Map<string, string>;
beforeEach(() => {
  storage = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('repairObject / repairKeyed / repairList', () => {
  it('keeps every valid field and takes only the invalid one from the baseline', () => {
    const base = baseSupply.sources[0];
    const raw = { ...clone(base), enabled: !base!.enabled, efficiency: 0, capacityFactor: 0.42 };
    const r = repairObject(SupplySourceSchema, raw, base);
    expect(r.repaired).toBe(true);
    expect(r.value?.enabled).toBe(!base!.enabled);
    expect(r.value?.capacityFactor).toBe(0.42);
    expect(r.value?.efficiency).toBe(base!.efficiency);
  });

  it('a valid object is returned as is, not marked repaired', () => {
    const base = baseSupply.sources[0];
    expect(repairObject(SupplySourceSchema, clone(base), base).repaired).toBe(false);
  });

  it('drops an invalid item the baseline does not know, repairs the known ones', () => {
    const items = [{ ...clone(baseSupply.sources[1]), operatingLife: 0 }, { key: 'mystery' }];
    const r = repairKeyed(SupplySourceSchema, items, baseSupply.sources);
    expect(r.items.map((s) => s.key)).toEqual([baseSupply.sources[1]!.key]);
    expect(r.items[0]!.operatingLife).toBe(baseSupply.sources[1]!.operatingLife);
  });

  it('repairList keeps the valid items', () => {
    const good = clone(baseProject());
    const r = repairList(ProjectSchema, [good, { ...good, id: '' }, 7]);
    expect(r.items).toHaveLength(1);
    expect(r.repaired).toBe(true);
  });
});

function baseProject() {
  return ProjectSchema.parse({
    id: 'p1',
    name: 'task',
    channel: 'solar',
    owner: 'x',
    plannedStart: '2026-01-01',
    plannedEnd: '2026-06-01',
    progress: 0.5,
    milestones: [],
  });
}

describe('supply and demand scenarios', () => {
  it('a source with efficiency 0 repairs only that source; the other edits survive', () => {
    const saved = clone(baseSupply);
    saved.name = 'my edits';
    saved.sources[0] = { ...saved.sources[0]!, efficiency: 0, enabled: !saved.sources[0]!.enabled };
    saved.sources[2] = { ...saved.sources[2]!, capacityFactor: 0.33 };
    const r = repairSupplyScenario(saved, baseSupply);
    expect(r.repaired).toBe(true);
    expect(r.scenario?.name).toBe('my edits');
    expect(r.scenario?.sources[0]!.efficiency).toBe(baseSupply.sources[0]!.efficiency);
    expect(r.scenario?.sources[0]!.enabled).toBe(saved.sources[0]!.enabled);
    expect(r.scenario?.sources[2]!.capacityFactor).toBe(0.33);
  });

  it('a slot that was never saved is not a repair', () => {
    expect(repairSupplyScenario(undefined, baseSupply)).toEqual({ scenario: null, repaired: false });
    expect(repairDemandScenario(undefined, demandPresets.medium)).toEqual({ scenario: null, repaired: false });
  });

  it('a sector with a bad field repairs only that field of that sector', () => {
    const saved = clone(demandPresets.medium);
    saved.sectors[0] = { ...saved.sectors[0]!, loadFactor: 0, growthRate: 0.07 };
    const r = repairDemandScenario(saved, demandPresets.medium);
    expect(r.repaired).toBe(true);
    expect(r.scenario?.sectors[0]!.growthRate).toBe(0.07);
    expect(r.scenario?.sectors[0]!.loadFactor).toBe(demandPresets.medium.sectors[0]!.loadFactor);
  });

  it('garbage in a slot falls back to nothing (the preset is used) and is reported', () => {
    expect(repairSupplyScenario('oops', baseSupply)).toEqual({ scenario: null, repaired: true });
  });
});

describe('priority store merge', () => {
  const current = {
    ...usePriorityStore.getState(),
  };

  it('keeps the valid weights when the scores are bad', () => {
    takeRepaired();
    const weights = { sustainability: 5, affordability: 1, security: 2, feasibility: 3 };
    const out = mergePriority({ weights, scores: { solar: { security: 99 } }, minFeasibility: 0.5 }, current);
    expect(out.weights).toEqual(weights);
    expect(out.minFeasibility).toBe(0.5);
    expect(out.scores).toEqual({});
    expect(takeRepaired()).toEqual(['priority']);
    expect(JSON.parse(storage.get('energy-dashboard/priority/backup')!).minFeasibility).toBe(0.5);
  });

  it('keeps the valid scores and drops only the bad one', () => {
    const good = TrilemmaScoreSchema.parse({ security: 1, affordability: 2, sustainability: 3, feasibility: 0.5 });
    const out = mergePriority({ scores: { solar: good, wind: { security: 'x' } } }, current);
    expect(out.scores).toEqual({ solar: good });
  });

  it('clean state is not a repair and writes no backup', () => {
    takeRepaired();
    mergePriority({ minFeasibility: 0.3 }, current);
    expect(takeRepaired()).toEqual([]);
    expect(storage.size).toBe(0);
  });
});

describe('backup and notification registry', () => {
  it('backupRaw writes <key>/backup', () => {
    backupRaw('k', { a: 1 });
    expect(storage.get('k/backup')).toBe('{"a":1}');
  });

  it('takeRepaired returns each store once and then nothing', () => {
    markRepaired('supply');
    markRepaired('supply');
    expect(takeRepaired()).toEqual(['supply']);
    expect(takeRepaired()).toEqual([]);
  });
});

describe('source edits that would not load again', () => {
  it('sanitizeSourcePatch clamps a life of 0 and an efficiency of 0', () => {
    expect(sanitizeSourcePatch({ operatingLife: 0, efficiency: 0 })).toEqual({ operatingLife: 1, efficiency: 0.01 });
    expect(sanitizeSourcePatch({ operatingLife: 12.6 }).operatingLife).toBe(13);
    expect(sanitizeSourcePatch({ capitalCost: -3 }).capitalCost).toBe(0);
    expect('operatingLife' in sanitizeSourcePatch({ operatingLife: Number.NaN })).toBe(false);
    // the capital-cost trend and floor stay inside the schema's ranges, and a non-number is dropped
    expect(sanitizeSourcePatch({ capexTrend: -0.9, capexFloor: 1.5 })).toEqual({ capexTrend: -0.5, capexFloor: 1 });
    expect(sanitizeSourcePatch({ capexTrend: 0.9, capexFloor: -1 })).toEqual({ capexTrend: 0.5, capexFloor: 0 });
    expect(sanitizeSourcePatch({ capexTrend: -0.03 }).capexTrend).toBe(-0.03);
    expect('capexTrend' in sanitizeSourcePatch({ capexTrend: Number.NaN })).toBe(false);
    expect(sanitizeSourcePatch({ efficiency: 0.5, enabled: true })).toEqual({ efficiency: 0.5, enabled: true });
  });

  it('updateSource never stores a scenario that fails its schema', () => {
    const st = useSupplyStore.getState;
    const key = st().scenario.sources.find((s) => s.operatingLife !== undefined)!.key;
    st().updateSource(key, { operatingLife: 0, efficiency: 0 });
    const src = st().scenario.sources.find((s) => s.key === key)!;
    expect(src.operatingLife).toBe(1);
    expect(src.efficiency === undefined || src.efficiency > 0).toBe(true);
    st().reset();
  });
});
