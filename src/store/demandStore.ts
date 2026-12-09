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

/** מצב הביקוש: שלושת התרחישים המוכנים, כל אחד עם העריכות שלו, והתרחיש הנבחר. */
interface DemandState {
  /** התרחיש המוכן שנבחר בתפריט. */
  active: DemandPreset;
  /** כל אחד משלושת התרחישים, עם השינויים שהמשתמש עשה בו. */
  scenarios: Record<DemandPreset, DemandScenario>;
  /** התרחיש הפעיל (= scenarios[active]), לנוחות הסלקטורים. */
  scenario: DemandScenario;
  select: (preset: DemandPreset) => void;
  updateSector: (key: string, patch: Partial<SectorDemand>) => void;
  /** Patches several sectors in one update (a group slider), keyed by sector key. */
  updateSectors: (patches: Record<string, Partial<SectorDemand>>) => void;
  /** מעדכן את אחוזי ההתייעלות והחיסכון. */
  setMeasures: (patch: Partial<Measures>) => void;
  /** טוען תרחיש (פתיחה או שכפול) לתרחיש המוכן שלו, או לפעיל אם אין לו, ובוחר בו. */
  setScenario: (s: DemandScenario) => void;
  rename: (name: string) => void;
  /** מחזיר רק את התרחיש הפעיל לערכי הדוגמה שלו. */
  reset: () => void;
}

const initialScenarios = (): Record<DemandPreset, DemandScenario> =>
  Object.fromEntries(DEMAND_PRESETS.map((p) => [p, structuredClone(demandPresets[p])])) as Record<DemandPreset, DemandScenario>;

/** מעדכן את התרחיש הפעיל בשני המקומות. */
const patchActive =
  (fn: (s: DemandScenario) => DemandScenario) =>
  (st: DemandState): Partial<DemandState> => {
    const scenario = fn(st.scenario);
    return { scenario, scenarios: { ...st.scenarios, [st.active]: scenario } };
  };

/** חנות תרחישי הביקוש (נשמרת ב-localStorage, גרסה 2). */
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
      // גרסה 3: מגזרי חימום וקירור ותתי-מגזרי תחבורה (upgradeDemand ב-merge מוסיף אותם, בלי לשנות את הסך).
      // גרסה 4: יחידות SI (פורמט v2).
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
      // כל תרחיש נבדק בנפרד; תרחיש לא תקין מוחלף בערכי הדוגמה שלו.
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
