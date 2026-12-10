import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DEFAULT_DEMAND_PRESET, DEFAULT_SUPPLY_PRESET, DEMAND_PRESETS, SUPPLY_PRESETS, supplyPresets } from '../data/baseline';
import { HISTORY_UNTIL } from '../data/history';
import { scenarioYears } from '../data/scenarioPlan';
import { upgradeSupply } from '../data/upgradeSupply';
import type { DemandTotal } from '../model/demand';
import { migrateSupplyV1 } from '../io/migrateV1';
import { defaultRule, fuelBandOf, fuelBandRule, isFuelRuleKey, retargetRule } from '../model/rules';
import { interpolateCapacity, SCALE_FROM_YEAR, scaleCapacityFrom } from '../model/supply';
import { applyRule } from '../model/scenarioPlan';
import { SupplyScenarioSchemaV1 } from '../schema/v1';
import {
  DemandPresetSchema,
  SupplyPresetSchema,
  SupplyScenarioSchema,
  SupplySourceSchema,
  type DemandPreset,
  type SourceRule,
  type SupplyPreset,
  type SupplyScenario,
  type SupplySource,
} from '../schema';
import { useDemandStore } from './demandStore';
import { backupRaw, markRepaired, repairKeyed, repairObject } from './persistRecovery';
import { safeJSONStorage } from './safeStorage';
import { sanitizeSourcePatch } from './sourcePatch';

/** The fuel bands that carry a share of the fuel demand (their rule is a ramp, see `fuelBandRule`). */
export type FuelBandKey = 'importClean' | 'hydrogenImport';

/** The nine supply scenarios: [demand scenario][policy]. */
type Grid = Record<DemandPreset, Record<SupplyPreset, SupplyScenario>>;

/** The supply state: the nine scenarios, the selected one, and the auto-adjust undo point. */
interface SupplyState {
  /** The selected demand scenario (synchronised from demandStore): decides which row of scenarios is shown. */
  demandPreset: DemandPreset;
  /** The policy selected in the menu. */
  active: SupplyPreset;
  /** Nine scenarios: for each demand scenario, three policies, each with the changes the user made in it. */
  scenarios: Grid;
  /** The active scenario (= scenarios[demandPreset][active]), for the selectors' convenience. */
  scenario: SupplyScenario;
  /**
   * The scenario before the last auto-fill, for undo. Not kept in localStorage.
   * Any other edit clears it, so undo does not erase edits made after the adjustment.
   */
  previous: SupplyScenario | null;
  select: (preset: SupplyPreset) => void;
  /** Called when the demand scenario changes. */
  setDemandPreset: (preset: DemandPreset) => void;
  setFillPriority: (keys: string[]) => void;
  /** Replaces the scenario with the fill result and keeps the previous one for undo. */
  applyAutoFill: (s: SupplyScenario) => void;
  undoAutoFill: () => void;
  updateSource: (key: string, patch: Partial<SupplySource>) => void;
  /** Patches several sources in one update (a category slider or checkbox), keyed by source key. */
  updateSources: (patches: Record<string, Partial<SupplySource>>) => void;
  /**
   * Sets a fuel band's share of the fuel demand at the horizon and/or its start year (the last year without a share): its rule
   * becomes the linear ramp `fuelBandRule` gives. Fuel bands have no capacity curve, so nothing else changes; one undoable step.
   */
  setFuelBand: (key: FuelBandKey, patch: { share?: number; start?: number }) => void;
  /**
   * Loads a scenario (open or duplicate) into its place by preset and demandPreset (if absent: the selected ones), and selects it.
   * If it belongs to another demand scenario, the demand moves to it too.
   */
  setScenario: (s: SupplyScenario) => void;
  /**
   * Edits a channel's build-out rule (a patch of its fields; the channel goes to rule mode): its curve is rewritten from the
   * rule and the gas refilled against `totals` (net demand). Undo restores the scenario from before the edit.
   */
  setRule: (key: string, patch: Partial<SourceRule>, totals: DemandTotal[]) => void;
  /** `setRule` for several channels at once (a group slider). */
  setRules: (patches: Record<string, Partial<SourceRule>>, totals: DemandTotal[]) => void;
  /**
   * Sets channels' installed power (W) at `year` (the horizon): a channel in rule mode keeps its rule's shape and scales it
   * to land on the target (the existing fleet stays), any other scales its stored points from 2030 on (`scaleCapacityFrom`).
   * One undoable step; the gas is refilled against `totals`.
   */
  setHorizonPower: (targets: Record<string, number>, year: number, totals: DemandTotal[]) => void;
  /** Attaches a channel to its rule again (or gives it a default one) and rewrites its curve from it. */
  attachRule: (key: string, totals: DemandTotal[]) => void;
  /** Detaches a channel from its rule: its stored curve is the truth, and the rule is kept for later. */
  detachRule: (key: string) => void;
  rename: (name: string) => void;
  /** Restores only the active scenario to its sample values. */
  reset: () => void;
}

const initialScenarios = (): Grid =>
  Object.fromEntries(
    DEMAND_PRESETS.map((d) => [d, Object.fromEntries(SUPPLY_PRESETS.map((p) => [p, structuredClone(supplyPresets[d][p])]))]),
  ) as Grid;

/** The grid with a new scenario in one place. */
const withSlot = (g: Grid, d: DemandPreset, p: SupplyPreset, s: SupplyScenario): Grid => ({
  ...g,
  [d]: { ...g[d], [p]: s },
});

/** Updates the active scenario in both places, and clears the undo point (a manual edit). */
const patchActive =
  (fn: (s: SupplyScenario) => SupplyScenario) =>
  (st: SupplyState): Partial<SupplyState> => {
    const scenario = fn(st.scenario);
    return { scenario, scenarios: withSlot(st.scenarios, st.demandPreset, st.active, scenario), previous: null };
  };

/**
 * Like `patchActive`, but the edit can be undone: the scenario from before the first such edit since the last
 * other edit is kept (so a slider drag undoes as one step).
 */
const patchUndoable =
  (fn: (s: SupplyScenario) => SupplyScenario) =>
  (st: SupplyState): Partial<SupplyState> => ({
    ...patchActive(fn)(st),
    previous: st.previous ?? st.scenario,
  });

/** A source whose stored curve is edited directly leaves rule mode: the points are the truth now. */
const detachIfEdited = (src: SupplySource, patch: Partial<SupplySource>): SupplySource => {
  const next = { ...src, ...patch };
  return patch.capacity && next.rule?.mode === 'rule' && !isFuelRuleKey(next.key) ? { ...next, rule: { ...next.rule, mode: 'points' } } : next;
};

/** `next` with every channel whose curve differs from `prev`'s (an auto-adjust wrote to it) detached from its rule. */
const detachChanged = (prev: SupplyScenario, next: SupplyScenario): SupplyScenario => ({
  ...next,
  sources: next.sources.map((s) => {
    const before = prev.sources.find((x) => x.key === s.key);
    return before && before.capacity !== s.capacity && JSON.stringify(before.capacity) !== JSON.stringify(s.capacity)
      ? detachIfEdited(s, { capacity: s.capacity })
      : s;
  }),
});

/**
 * A saved scenario, repaired: a source (or a field of a source) that fails the schema takes its value from the preset's
 * source of the same key, instead of the whole scenario falling back to the preset. `scenario` is null when the slot
 * holds nothing usable; `repaired` says whether anything saved was invalid (absent = nothing to repair).
 */
export function repairSupplyScenario(
  raw: unknown,
  base: SupplyScenario,
): { scenario: SupplyScenario | null; repaired: boolean } {
  if (raw === undefined) return { scenario: null, repaired: false };
  const ok = SupplyScenarioSchema.safeParse(raw);
  if (ok.success) return { scenario: ok.data, repaired: false };
  if (typeof raw !== 'object' || raw === null) return { scenario: null, repaired: true };
  const { items } = repairKeyed(SupplySourceSchema, (raw as { sources?: unknown }).sources, base.sources);
  const res = repairObject(SupplyScenarioSchema, { ...raw, sources: items }, base);
  return { scenario: res.value, repaired: true };
}

/**
 * The supply scenarios store (persisted, version 6). It follows the demand store's chosen preset through `linkStores()`
 * (called from `main.tsx`), not as a side effect of importing this module.
 */
export const useSupplyStore = create<SupplyState>()(
  persist(
    (set, get) => ({
      demandPreset: useDemandStore.getState().active,
      active: DEFAULT_SUPPLY_PRESET,
      scenarios: initialScenarios(),
      scenario: structuredClone(supplyPresets[useDemandStore.getState().active][DEFAULT_SUPPLY_PRESET]),
      previous: null,
      select: (active) => set((st) => ({ active, scenario: st.scenarios[st.demandPreset][active], previous: null })),
      setDemandPreset: (demandPreset) => {
        // A real no-op: `set({})` would still notify every subscriber.
        if (get().demandPreset === demandPreset) return;
        set((st) => ({ demandPreset, scenario: st.scenarios[demandPreset][st.active], previous: null }));
      },
      setFillPriority: (fillPriority) => set(patchActive((sc) => ({ ...sc, fillPriority }))),
      applyAutoFill: (next) =>
        set((st) => ({ ...patchActive(() => detachChanged(st.scenario, next))(st), previous: st.scenario })),
      undoAutoFill: () =>
        set((st) => {
          const prev = st.previous;
          return prev ? patchActive(() => prev)(st) : {};
        }),
      updateSource: (key, patch) =>
        set(
          patchActive((sc) => ({
            ...sc,
            sources: sc.sources.map((s) => (s.key === key ? detachIfEdited(s, sanitizeSourcePatch(patch)) : s)),
          })),
        ),
      updateSources: (patches) =>
        set(
          patchActive((sc) => ({
            ...sc,
            sources: sc.sources.map((s) => (patches[s.key] ? detachIfEdited(s, sanitizeSourcePatch(patches[s.key]!)) : s)),
          })),
        ),
      setRules: (patches, totals) =>
        set(
          patchUndoable((sc) => {
            const keys = Object.keys(patches).filter((k) => sc.sources.some((s) => s.key === k));
            let next: SupplyScenario = {
              ...sc,
              sources: sc.sources.map((s) =>
                patches[s.key] && keys.includes(s.key)
                  ? { ...s, rule: { ...(s.rule ?? defaultRule(s, totals[0]?.year ?? 2025)), ...patches[s.key], mode: 'rule' } }
                  : s,
              ),
            };
            for (const k of keys) next = applyRule(next, k, totals, { historyUntil: HISTORY_UNTIL });
            return next;
          }),
        ),
      setHorizonPower: (targets, year, totals) =>
        set(
          patchUndoable((sc) => {
            const baseYear = totals[0]?.year ?? 2025;
            const ruled: string[] = [];
            let next: SupplyScenario = {
              ...sc,
              sources: sc.sources.map((s) => {
                const target = targets[s.key];
                if (target === undefined) return s;
                if (s.rule?.mode === 'rule' && !isFuelRuleKey(s.key)) {
                  ruled.push(s.key);
                  const fleet = interpolateCapacity(s.capacity, baseYear);
                  const { initial, rate, total } = retargetRule(s.rule, year, Math.max(0, target - fleet));
                  return { ...s, rule: { ...s.rule, initial, rate, ...(total === undefined ? {} : { total }) } };
                }
                return detachIfEdited(s, { capacity: scaleCapacityFrom(s.capacity, SCALE_FROM_YEAR, year, target) });
              }),
            };
            for (const k of ruled) next = applyRule(next, k, totals, { historyUntil: HISTORY_UNTIL });
            return next;
          }),
        ),
      setRule: (key, patch, totals) => get().setRules({ [key]: patch }, totals),
      attachRule: (key, totals) => get().setRules({ [key]: {} }, totals),
      detachRule: (key) =>
        set(
          patchUndoable((sc) => ({
            ...sc,
            sources: sc.sources.map((s) =>
              s.key === key && s.rule?.mode === 'rule' ? { ...s, rule: { ...s.rule, mode: 'points' } } : s,
            ),
          })),
        ),
      setFuelBand: (key, patch) =>
        set(
          patchUndoable((sc) => {
            const { baseYear, horizonYear } = scenarioYears(sc);
            return {
              ...sc,
              sources: sc.sources.map((s) => {
                if (s.key !== key) return s;
                const now = s.rule ? fuelBandOf(s.rule, horizonYear) : { share: 0, start: baseYear };
                const next = fuelBandRule(patch.share ?? now.share, patch.start ?? now.start, horizonYear);
                // a band detached from its rule (points mode) stays detached
                return { ...s, rule: s.rule?.mode === 'points' ? { ...next, mode: 'points' as const } : next };
              }),
            };
          }),
        ),
      setScenario: (s) => {
        const st = get();
        const demandPreset = s.demandPreset ?? st.demandPreset;
        const active = s.preset ?? st.active;
        const scenario = upgradeSupply({ ...s, preset: active, demandPreset }, supplyPresets[demandPreset][active]);
        set({
          demandPreset,
          active,
          scenario,
          scenarios: withSlot(st.scenarios, demandPreset, active, scenario),
          previous: null,
        });
        // The supply was fitted to a specific demand scenario: show it against that one. The supply store already
        // holds `demandPreset`, so the demand store's change reaches `setDemandPreset` (via linkStores) as a no-op.
        if (useDemandStore.getState().active !== demandPreset) useDemandStore.getState().select(demandPreset);
      },
      rename: (name) => set(patchActive((sc) => ({ ...sc, name }))),
      reset: () =>
        set((st) => patchActive(() => structuredClone(supplyPresets[st.demandPreset][st.active]))(st)),
    }),
    {
      name: 'energy-dashboard/supply',
      storage: safeJSONStorage,
      // Version 4: new sources (upgradeSupply in merge adds them, disabled).
      // Version 5: SI units (file format v2) and economics; scenarios of earlier versions are converted by `migrate`
      // and upgradeSupply fills in the rest.
      // Version 6: build-out rules on the sources (a legacy `planParams` is converted by upgradeSupply in merge).
      version: 6,
      partialize: (st) => ({ active: st.active, scenarios: st.scenarios }),
      // Earlier versions kept one scenario (1) or three (2): they go into the medium-demand row.
      migrate: (persisted, version) => {
        if (version >= 5) return persisted;
        let p = (persisted ?? {}) as { scenario?: unknown; active?: unknown; scenarios?: Record<string, unknown> };
        if (version === 2) p = { active: p.active, scenarios: { [DEFAULT_DEMAND_PRESET]: p.scenarios ?? {} } };
        else if (version < 2) {
          const old = SupplyScenarioSchemaV1.safeParse(p.scenario);
          if (!old.success) return {};
          const active = old.data.preset ?? DEFAULT_SUPPLY_PRESET;
          p = { active, scenarios: { [DEFAULT_DEMAND_PRESET]: { [active]: old.data } } };
        }
        // v1 (GW / %) → v2 (SI); an invalid scenario is dropped and merge returns it to its sample values.
        const scenarios: Record<string, Record<string, unknown>> = {};
        for (const [d, row] of Object.entries(p.scenarios ?? {})) {
          scenarios[d] = {};
          for (const [k, v] of Object.entries((row ?? {}) as Record<string, unknown>)) {
            const old = SupplyScenarioSchemaV1.safeParse(v);
            if (old.success) scenarios[d][k] = migrateSupplyV1(old.data);
          }
        }
        return { active: p.active, scenarios };
      },
      // Each scenario is checked separately; an invalid scenario is replaced by its sample values.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as { active?: unknown; scenarios?: Record<string, Record<string, unknown>> };
        const active = SupplyPresetSchema.safeParse(p.active).data ?? current.active;
        const demandPreset = DemandPresetSchema.safeParse(useDemandStore.getState().active).data ?? current.demandPreset;
        let scenarios = current.scenarios;
        let repaired = false;
        for (const d of DEMAND_PRESETS) {
          for (const preset of SUPPLY_PRESETS) {
            const { scenario, repaired: fixed } = repairSupplyScenario(p.scenarios?.[d]?.[preset], supplyPresets[d][preset]);
            if (fixed) repaired = true;
            if (scenario) {
              const s = upgradeSupply({ ...scenario, preset, demandPreset: d }, supplyPresets[d][preset]);
              scenarios = withSlot(scenarios, d, preset, s);
            }
          }
        }
        if (repaired) {
          backupRaw('energy-dashboard/supply', persisted);
          markRepaired('supply');
        }
        return { ...current, demandPreset, active, scenarios, scenario: scenarios[demandPreset][active] };
      },
    },
  ),
);
