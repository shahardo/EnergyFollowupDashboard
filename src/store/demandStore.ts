import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DEFAULT_DEMAND_PRESET, DEMAND_PRESETS, demandPresets } from '../data/baseline';
import { upgradeDemand } from '../data/upgradeDemand';
import { NO_MEASURES } from '../model/measures';
import {
  DemandPresetSchema,
  DemandScenarioSchema,
  SectorDemandSchema,
  type DemandPreset,
  type DemandScenario,
  type Measures,
  type SectorDemand,
} from '../schema';
import { backupRaw, markRepaired, repairKeyed, repairObject } from './persistRecovery';
import { safeJSONStorage } from './safeStorage';

/**
 * A saved demand scenario, repaired: a sector (or a field of a sector) that fails the schema takes its value from the
 * preset's sector of the same key, instead of the whole scenario falling back to the preset. `scenario` is null when the
 * slot holds nothing usable; `repaired` says whether anything saved was invalid (absent = nothing to repair).
 */
export function repairDemandScenario(
  raw: unknown,
  base: DemandScenario,
): { scenario: DemandScenario | null; repaired: boolean } {
  if (raw === undefined) return { scenario: null, repaired: false };
  const ok = DemandScenarioSchema.safeParse(raw);
  if (ok.success) return { scenario: ok.data, repaired: false };
  if (typeof raw !== 'object' || raw === null) return { scenario: null, repaired: true };
  const { items } = repairKeyed(SectorDemandSchema, (raw as { sectors?: unknown }).sectors, base.sectors);
  const res = repairObject(DemandScenarioSchema, { ...raw, sectors: items }, base);
  return { scenario: res.value, repaired: true };
}

/** The demand state: the three ready-made scenarios, each with its own edits, and the selected scenario. */
interface DemandState {
  /** The ready-made scenario selected in the menu. */
  active: DemandPreset;
  /** Each of the three scenarios, with the changes the user made in it. */
  scenarios: Record<DemandPreset, DemandScenario>;
  /** The active scenario (= scenarios[active]), for the selectors' convenience. */
  scenario: DemandScenario;
  select: (preset: DemandPreset) => void;
  updateSector: (key: string, patch: Partial<SectorDemand>) => void;
  /** Patches several sectors in one update (a group slider), keyed by sector key. */
  updateSectors: (patches: Record<string, Partial<SectorDemand>>) => void;
  /** Updates the efficiency and saving percentages. */
  setMeasures: (patch: Partial<Measures>) => void;
  /** Loads a scenario (open or duplicate) into its own preset, or the active one if it has none, and selects it. */
  setScenario: (s: DemandScenario) => void;
  rename: (name: string) => void;
  /** Restores only the active scenario to its sample values. */
  reset: () => void;
}

const initialScenarios = (): Record<DemandPreset, DemandScenario> =>
  Object.fromEntries(DEMAND_PRESETS.map((p) => [p, structuredClone(demandPresets[p])])) as Record<DemandPreset, DemandScenario>;

/** Updates the active scenario in both places. */
const patchActive =
  (fn: (s: DemandScenario) => DemandScenario) =>
  (st: DemandState): Partial<DemandState> => {
    const scenario = fn(st.scenario);
    return { scenario, scenarios: { ...st.scenarios, [st.active]: scenario } };
  };

/** The demand scenarios store (kept in localStorage, version 2). */
export const useDemandStore = create<DemandState>()(
  persist(
    (set) => ({
      active: DEFAULT_DEMAND_PRESET,
      scenarios: initialScenarios(),
      scenario: structuredClone(demandPresets[DEFAULT_DEMAND_PRESET]),
      select: (active) => set((st) => ({ active, scenario: st.scenarios[active] })),
      updateSector: (key, patch) =>
        set(
          patchActive((sc) => ({
            ...sc,
            sectors: sc.sectors.map((s) => (s.key === key ? { ...s, ...patch } : s)),
          })),
        ),
      updateSectors: (patches) =>
        set(
          patchActive((sc) => ({
            ...sc,
            sectors: sc.sectors.map((s) => (patches[s.key] ? { ...s, ...patches[s.key] } : s)),
          })),
        ),
      setMeasures: (patch) =>
        set(
          patchActive((sc) => ({
            ...sc,
            measures: { ...NO_MEASURES, ...sc.measures, ...patch },
          })),
        ),
      setScenario: (s) =>
        set((st) => {
          const active = s.preset ?? st.active;
          const scenario = upgradeDemand({ ...s, preset: active }, demandPresets[active]);
          return { active, scenario, scenarios: { ...st.scenarios, [active]: scenario } };
        }),
      rename: (name) => set(patchActive((sc) => ({ ...sc, name }))),
      reset: () => set((st) => patchActive(() => structuredClone(demandPresets[st.active]))(st)),
    }),
    {
      name: 'energy-dashboard/demand',
      storage: safeJSONStorage,
      // Version 3: heating and cooling sectors and transport sub-sectors (upgradeDemand in merge adds them, without changing the total).
      // Version 4: SI units (the v2 format).
      // Version 5: the presets come from the demand-model workbook (yearly series). State from an earlier version holds
      // the old parametric sample presets, so its scenarios are dropped and every slot starts from the new presets
      // (only the chosen preset is kept). A scenario saved to a file still opens (v1 files are converted).
      // Version 6: the workbook presets got their efficiency / saving measures and sector efficiency rates back.
      version: 6,
      partialize: (st) => ({ active: st.active, scenarios: st.scenarios }),
      migrate: (persisted, version) => {
        if (version >= 6) return persisted;
        const p = (persisted ?? {}) as { active?: unknown; scenario?: { preset?: unknown } };
        return { active: p.active ?? p.scenario?.preset };
      },
      // Each scenario is checked separately; an invalid scenario is replaced by its sample values.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as { active?: unknown; scenarios?: Record<string, unknown> };
        const active = DemandPresetSchema.safeParse(p.active).data ?? current.active;
        const scenarios = { ...current.scenarios };
        let repaired = false;
        for (const preset of DEMAND_PRESETS) {
          const r = repairDemandScenario(p.scenarios?.[preset], demandPresets[preset]);
          if (r.repaired) repaired = true;
          if (r.scenario) scenarios[preset] = upgradeDemand({ ...r.scenario, preset }, demandPresets[preset]);
        }
        if (repaired) {
          backupRaw('energy-dashboard/demand', persisted);
          markRepaired('demand');
        }
        return { ...current, active, scenarios, scenario: scenarios[active] };
      },
    },
  ),
);
