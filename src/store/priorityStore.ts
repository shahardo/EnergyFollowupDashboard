import { useMemo } from 'react';
import { z } from 'zod';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { defaultWeights, scoreFor } from '../data/trilemma';
import { migrateScoreV1 } from '../io/migrateV1';
import { PRIORITY_AXES, type PriorityAxis, type PriorityWeights } from '../model/priority';
import { fromPct } from '../model/units';
import { TrilemmaScoreSchema, type TrilemmaScore } from '../schema';
import type { TrilemmaScoreV1 } from '../schema/v1';
import { backupRaw, markRepaired } from './persistRecovery';
import { safeJSONStorage } from './safeStorage';

/** The early-retirement years that can be chosen. */
export const RETIRE_YEARS = [2030, 2035, 2040, 2045, 2050] as const;

/** The default parameters (except the weights). */
const PRIORITY_DEFAULTS = { minFeasibility: 0.2, retireBelow: 5, retireByYear: 2040 };

/** The priority tool's parameters. */
type PriorityOptions = typeof PRIORITY_DEFAULTS;

/**
 * The priority tool's state, and the edited trilemma scores (shared with the trilemma and pyramid tabs). The cap and the
 * start years of a channel are fields of the supply scenario's source (`maxPower`, `earliestYear`, `realisticYear`).
 */
interface PriorityState extends PriorityOptions {
  weights: PriorityWeights;
  /** Edited scores, by channel key. A channel that was not edited gets the sample values (scoreFor). */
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
    scores: z.record(z.string(), TrilemmaScoreSchema),
    minFeasibility: z.number().min(0).max(1),
    retireBelow: z.number().min(0).max(10),
    retireByYear: z.number().int(),
  })
  .partial();

/**
 * State saved in version 1 (percent, GW) → version 2 (fractions, W). An invalid field stays as it is and is rejected in
 * merge. Caps (`maxGW`) are dropped: they live on the supply scenario's sources now.
 */
/** Whether a persisted value looks like a v1 trilemma score (it has `feasibilityPct`). */
const isScoreV1 = (v: unknown): v is TrilemmaScoreV1 =>
  typeof v === 'object' && v !== null && typeof (v as { feasibilityPct?: unknown }).feasibilityPct === 'number';

function migratePriorityV1(persisted: unknown): unknown {
  const p = (persisted ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = { ...p };
  delete out.maxGW;
  delete out.minFeasibilityPct;
  if (typeof p.minFeasibilityPct === 'number') out.minFeasibility = fromPct(p.minFeasibilityPct);
  if (p.scores && typeof p.scores === 'object') {
    out.scores = Object.fromEntries(
      Object.entries(p.scores as Record<string, unknown>).map(([k, v]) => [
        k,
        // A v1 score has `feasibilityPct`; the rest is left for the schema to repair.
        isScoreV1(v) ? migrateScoreV1(v) : v,
      ]),
    );
  }
  return out;
}

/**
 * Merges saved priority state into the defaults, field by field: weights, each edited score, and each option are checked
 * on their own, so one bad value costs only itself. A repair keeps a backup of the saved blob and is reported once.
 */
export function mergePriority<T extends PriorityOptions & { weights: PriorityWeights; scores: Record<string, TrilemmaScore> }>(
  persisted: unknown,
  current: T,
): T {
  const p = (typeof persisted === 'object' && persisted !== null ? persisted : {}) as Record<string, unknown>;
  let bad = persisted !== undefined && persisted !== null && typeof persisted !== 'object';
  const out: Record<string, unknown> = {};
  for (const [k, field] of Object.entries(PersistedSchema.shape)) {
    if (k === 'scores') continue;
    const r = field.safeParse(p[k]);
    if (r.success) {
      if (r.data !== undefined) out[k] = r.data;
    } else bad = true;
  }
  if (p.scores !== undefined) {
    if (typeof p.scores !== 'object' || p.scores === null) bad = true;
    else {
      const scores: Record<string, TrilemmaScore> = {};
      for (const [key, v] of Object.entries(p.scores)) {
        const r = TrilemmaScoreSchema.safeParse(v);
        if (r.success) scores[key] = r.data;
        else bad = true;
      }
      out.scores = scores;
    }
  }
  if (typeof out.retireByYear === 'number' && !(RETIRE_YEARS as readonly number[]).includes(out.retireByYear)) {
    delete out.retireByYear;
    bad = true;
  }
  if (bad) {
    backupRaw('energy-dashboard/priority', persisted);
    markRepaired('priority');
  }
  return { ...current, ...out };
}

/** The priority tool's store (kept in localStorage; an invalid state is replaced by the defaults, field by field). */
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
      // Version 2: SI units (feasibility as a fraction, caps in W). A state from version 1 is converted.
      version: 2,
      migrate: (persisted, version) => (version >= 2 ? persisted : migratePriorityV1(persisted)),
      partialize: (st) => ({
        weights: st.weights,
        scores: st.scores,
        minFeasibility: st.minFeasibility,
        retireBelow: st.retireBelow,
        retireByYear: st.retireByYear,
      }),
      merge: (persisted, current) => mergePriority(persisted, current),
    },
  ),
);

/** A channel's score function: the edited score, or the sample values. */
const scoreFrom =
  (scores: Record<string, TrilemmaScore>) =>
  (key: string): TrilemmaScore =>
    scores[key] ?? scoreFor(key);

/** The score function over the scores in the store (stable as long as the scores do not change). */
export function useScoreOf(): (key: string) => TrilemmaScore {
  const scores = usePriorityStore((s) => s.scores);
  return useMemo(() => scoreFrom(scores), [scores]);
}
