import { baselineProjects, demandPresets, supplyPresets } from '../data/baseline';
import type { ScenarioKind } from '../schema';
import { useDemandStore } from '../store/demandStore';
import { useProjectsStore } from '../store/projectsStore';
import { useSupplyStore } from '../store/supplyStore';
import { forgetSaved, hasUnsavedEdits, markSaved } from './editState';
import type { ParsedFile } from './scenarioFiles';

/** A scenario slot: where a loaded file would go, its key, its value now and its preset. */
interface Slot {
  key: string;
  current: unknown;
  preset: unknown;
}

/** The slot a file would be loaded into (a file names its preset, else the active one), as `setScenario` decides. */
export function targetSlot(parsed: ParsedFile): Slot {
  if (parsed.kind === 'demand') {
    const st = useDemandStore.getState();
    const p = parsed.data.preset ?? st.active;
    return { key: `demand:${p}`, current: st.scenarios[p], preset: demandPresets[p] };
  }
  if (parsed.kind === 'supply') {
    const st = useSupplyStore.getState();
    const dp = parsed.data.demandPreset ?? st.demandPreset;
    const p = parsed.data.preset ?? st.active;
    return { key: `supply:${dp}:${p}`, current: st.scenarios[dp][p], preset: supplyPresets[dp][p] };
  }
  return { key: 'projects', current: useProjectsStore.getState().data, preset: baselineProjects };
}

/** The active slot of a kind (what Save writes, what Reset restores). */
export function activeSlot(kind: ScenarioKind): Slot {
  if (kind === 'demand') {
    const st = useDemandStore.getState();
    return { key: `demand:${st.active}`, current: st.scenarios[st.active], preset: demandPresets[st.active] };
  }
  if (kind === 'supply') {
    const st = useSupplyStore.getState();
    return {
      key: `supply:${st.demandPreset}:${st.active}`,
      current: st.scenario,
      preset: supplyPresets[st.demandPreset][st.active],
    };
  }
  return { key: 'projects', current: useProjectsStore.getState().data, preset: baselineProjects };
}

/** Whether loading `parsed` would replace edits that were not loaded from or saved to a file. */
export const wouldReplaceEdits = (parsed: ParsedFile): boolean => {
  const slot = targetSlot(parsed);
  return hasUnsavedEdits(slot.key, slot.current, slot.preset);
};

/** The active slot of a kind now matches a file (it was just loaded or saved). */
export const markActiveSaved = (kind: ScenarioKind): void => markSaved(activeSlot(kind).key, activeSlot(kind).current);

/** The active slot of a kind is back to its preset (after a reset). */
export const forgetActive = (kind: ScenarioKind): void => forgetSaved(activeSlot(kind).key);
