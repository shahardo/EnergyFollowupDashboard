import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { baselineProjects } from '../data/baseline';
import { DEMAND_PRESETS, SUPPLY_PRESETS } from '../data/baseline';
import { useDemandStore } from '../store/demandStore';
import { linkStores } from '../store/linkStores';
import { useProjectsStore } from '../store/projectsStore';
import { useSupplyStore } from '../store/supplyStore';
import { forgetActive, markActiveSaved, targetSlot, wouldReplaceEdits } from './slots';
import type { ParsedFile } from './scenarioFiles';

const demandFile = (): ParsedFile => ({ kind: 'demand', data: structuredClone(useDemandStore.getState().scenario) });
const supplyFile = (): ParsedFile => ({ kind: 'supply', data: structuredClone(useSupplyStore.getState().scenario) });
const projectsFile = (): ParsedFile => ({ kind: 'projects', data: structuredClone(baselineProjects) });

beforeAll(() => void linkStores());
beforeEach(() => {
  for (const p of DEMAND_PRESETS) {
    useDemandStore.getState().select(p);
    useDemandStore.getState().reset();
    forgetActive('demand');
  }
  useDemandStore.getState().select('medium');
  for (const p of SUPPLY_PRESETS) {
    useSupplyStore.getState().select(p);
    useSupplyStore.getState().reset();
    forgetActive('supply');
  }
  useProjectsStore.getState().reset();
  forgetActive('projects');
});

describe('wouldReplaceEdits', () => {
  it('is false for every untouched preset slot (a fresh start must not ask)', () => {
    for (const d of DEMAND_PRESETS) {
      useDemandStore.getState().select(d);
      expect(wouldReplaceEdits(demandFile()), `demand ${d}`).toBe(false);
      for (const p of SUPPLY_PRESETS) {
        useSupplyStore.getState().select(p);
        expect(wouldReplaceEdits(supplyFile()), `supply ${d}/${p}`).toBe(false);
      }
    }
    expect(wouldReplaceEdits(projectsFile())).toBe(false);
  });

  it('is true after an edit, false again once the edited scenario is saved, and false after a reset', () => {
    useDemandStore.getState().updateSector('residential', { growthRate: 0.09 });
    expect(wouldReplaceEdits(demandFile())).toBe(true);
    markActiveSaved('demand');
    expect(wouldReplaceEdits(demandFile())).toBe(false);
    useDemandStore.getState().updateSector('residential', { growthRate: 0.08 });
    expect(wouldReplaceEdits(demandFile())).toBe(true);
    forgetActive('demand');
    useDemandStore.getState().reset();
    expect(wouldReplaceEdits(demandFile())).toBe(false);
  });

  it('looks at the slot the file names, not the active one', () => {
    useDemandStore.getState().select('high');
    useDemandStore.getState().updateSector('residential', { growthRate: 0.09 });
    useDemandStore.getState().select('medium');
    const intoHigh: ParsedFile = { kind: 'demand', data: { ...structuredClone(useDemandStore.getState().scenario), preset: 'high' } };
    expect(targetSlot(intoHigh).key).toBe('demand:high');
    expect(wouldReplaceEdits(intoHigh)).toBe(true);
    expect(wouldReplaceEdits({ ...intoHigh, data: { ...intoHigh.data, preset: 'low' } } as ParsedFile)).toBe(false);
  });
});
