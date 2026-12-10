import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DemandScenarioSchema, SupplyScenarioSchema, type DemandScenario, type SupplyScenario } from '../schema';
import { backupRaw, markRepaired } from './persistRecovery';
import { safeJSONStorage } from './safeStorage';

/** Scenarios loaded for comparison. Shown as a dashed line on the chart, and do not affect the main calculation. */
interface CompareState {
  demand: DemandScenario | null;
  supply: SupplyScenario | null;
  setDemand: (s: DemandScenario | null) => void;
  setSupply: (s: SupplyScenario | null) => void;
  clear: () => void;
}

/** The comparison scenarios store (kept in localStorage). */
export const useCompareStore = create<CompareState>()(
  persist(
    (set) => ({
      demand: null,
      supply: null,
      setDemand: (demand) => set({ demand }),
      setSupply: (supply) => set({ supply }),
      clear: () => set({ demand: null, supply: null }),
    }),
    {
      name: 'energy-dashboard/compare',
      storage: safeJSONStorage,
      version: 1,
      partialize: (st) => ({ demand: st.demand, supply: st.supply }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<CompareState>;
        const d = DemandScenarioSchema.safeParse(p.demand);
        const s = SupplyScenarioSchema.safeParse(p.supply);
        // The two are independent: one invalid scenario does not drop the other. There is no baseline to repair a loaded
        // file from, so an invalid one is cleared, but a backup of the saved blob is kept.
        if ((p.demand != null && !d.success) || (p.supply != null && !s.success)) {
          backupRaw('energy-dashboard/compare', persisted);
          markRepaired('compare');
        }
        return { ...current, demand: d.success ? d.data : null, supply: s.success ? s.data : null };
      },
    },
  ),
);
