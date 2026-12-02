import { useMemo } from 'react';
import { z } from 'zod';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { defaultWeights, scoreFor } from '../data/trilemma';
import { migrateScoreV1 } from '../io/migrateV1';
import { PRIORITY_AXES, type PriorityAxis, type PriorityWeights } from '../model/priority';
import { fromPct } from '../model/units';
import { TrilemmaScoreSchema, type TrilemmaScore } from '../schema';
import { safeJSONStorage } from './safeStorage';

/** שנות ההשבתה המוקדמת שאפשר לבחור. */
export const RETIRE_YEARS = [2030, 2035, 2040, 2045, 2050] as const;

/** ברירות המחדל של הפרמטרים (מלבד המשקלות). */
export const PRIORITY_DEFAULTS = { minFeasibility: 0.2, retireBelow: 5, retireByYear: 2040 };

/** הפרמטרים של כלי התעדוף. */
type PriorityOptions = typeof PRIORITY_DEFAULTS;

/**
 * The priority tool's state, and the edited trilemma scores (shared with the trilemma and pyramid tabs). The cap and the
 * start years of a channel are fields of the supply scenario's source (`maxPower`, `earliestYear`, `realisticYear`).
 */
interface PriorityState extends PriorityOptions {
  weights: PriorityWeights;
  /** ציונים שנערכו, לפי מפתח ערוץ. ערוץ שלא נערך מקבל את ערכי הדוגמה (scoreFor). */
  scores: Record<string, TrilemmaScore>;
  setWeight: (axis: PriorityAxis, v: number) => void;
  setWeights: (w: PriorityWeights) => void;
  setOptions: (patch: Partial<PriorityOptions>) => void;
  setScore: (key: string, patch: Partial<TrilemmaScore>) => void;
  /** Restores the sample scores. */
  resetScores: () => void;
}

const WeightsSchema = z.object(
  Object.fromEntries(PRIORITY_AXES.map((a) => [a, z.number().min(0).max(100)])) as Record<PriorityAxis, z.ZodNumber>,
);
const PersistedSchema = z
  .object({
    weights: WeightsSchema,
    scores: z.record(TrilemmaScoreSchema),
    minFeasibility: z.number().min(0).max(1),
    retireBelow: z.number().min(0).max(10),
    retireByYear: z.number().int(),
  })
  .partial();

/**
 * State saved in version 1 (percent, GW) → version 2 (fractions, W). An invalid field stays as it is and is rejected in
 * merge. Caps (`maxGW`) are dropped: they live on the supply scenario's sources now.
 */
function migratePriorityV1(persisted: unknown): unknown {
  const p = (persisted ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = { ...p };
  delete out.maxGW;
  delete out.minFeasibilityPct;
  if (typeof p.minFeasibilityPct === 'number') out.minFeasibility = fromPct(p.minFeasibilityPct);
  if (p.scores && typeof p.scores === 'object') {
    out.scores = Object.fromEntries(
      Object.entries(p.scores as Record<string, { feasibilityPct?: number }>).map(([k, v]) => [
        k,
        v && typeof v.feasibilityPct === 'number' ? migrateScoreV1(v as never) : v,
      ]),
    );
  }
  return out;
}

/** חנות כלי התעדוף (נשמרת ב-localStorage; מצב לא תקין מוחלף בברירות המחדל, שדה אחר שדה). */
export const usePriorityStore = create<PriorityState>()(
  persist(
    (set) => ({
      ...PRIORITY_DEFAULTS,
      weights: defaultWeights,
      scores: {},
      setWeight: (axis, v) => set((st) => ({ weights: { ...st.weights, [axis]: v } })),
      setWeights: (weights) => set({ weights }),
      setOptions: (patch) => set(patch),
      setScore: (key, patch) =>
        set((st) => ({ scores: { ...st.scores, [key]: { ...(st.scores[key] ?? scoreFor(key)), ...patch } } })),
      resetScores: () => set({ scores: {} }),
    }),
    {
      name: 'energy-dashboard/priority',
      storage: safeJSONStorage,
      // גרסה 2: יחידות SI (יישימות כשבר, תקרות ב-W). מצב מגרסה 1 מומר.
      version: 2,
      migrate: (persisted, version) => (version >= 2 ? persisted : migratePriorityV1(persisted)),
      partialize: (st) => ({
        weights: st.weights,
        scores: st.scores,
        minFeasibility: st.minFeasibility,
        retireBelow: st.retireBelow,
        retireByYear: st.retireByYear,
      }),
      merge: (persisted, current) => {
        const parsed = PersistedSchema.safeParse(persisted ?? {});
        if (!parsed.success) return current;
        const p = parsed.data;
        return {
          ...current,
          ...p,
          ...(p.retireByYear !== undefined && !(RETIRE_YEARS as readonly number[]).includes(p.retireByYear)
            ? { retireByYear: current.retireByYear }
            : {}),
        };
      },
    },
  ),
);

/** פונקציית הציון של ערוץ: הציון שנערך, או ערכי הדוגמה. */
export const scoreFrom =
  (scores: Record<string, TrilemmaScore>) =>
  (key: string): TrilemmaScore =>
    scores[key] ?? scoreFor(key);

/** פונקציית הציון לפי הציונים שבחנות (יציבה כל עוד הציונים לא השתנו). */
export function useScoreOf(): (key: string) => TrilemmaScore {
  const scores = usePriorityStore((s) => s.scores);
  return useMemo(() => scoreFrom(scores), [scores]);
}
