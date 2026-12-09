import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DEFAULT_DEMAND_PRESET, DEFAULT_SUPPLY_PRESET, DEMAND_PRESETS, SUPPLY_PRESETS, supplyPresets } from '../data/baseline';
import { HISTORY_UNTIL } from '../data/history';
import { planGroupSource, planParamsOf, withPlanParams } from '../data/scenarioPlan';
import { upgradeSupply } from '../data/upgradeSupply';
import type { DemandTotal } from '../model/demand';
import { migrateSupplyV1 } from '../io/migrateV1';
import { defaultRule, isFuelRuleKey, retargetRule } from '../model/rules';
import { interpolateCapacity, SCALE_FROM_YEAR, scaleCapacityFrom } from '../model/supply';
import { applyRule, isRuleKey } from '../model/scenarioPlan';
import { SupplyScenarioSchemaV1 } from '../schema/v1';
import {
  DemandPresetSchema,
  SupplyPresetSchema,
  SupplyScenarioSchema,
  SupplySourceSchema,
  type DemandPreset,
  type ScenarioPlanParams,
  type SourceRule,
  type SupplyPreset,
  type SupplyScenario,
  type SupplySource,
} from '../schema';
import { useDemandStore } from './demandStore';
import { backupRaw, markRepaired, repairKeyed, repairObject } from './persistRecovery';
import { safeJSONStorage } from './safeStorage';
import { sanitizeSourcePatch } from './sourcePatch';

/** קבוצת פרמטרים אחת (מקור או דלק) בכללי תכנון התרחישים. */
export type PlanParamGroup = keyof ScenarioPlanParams;

/** תשעת תרחישי ההיצע: [תרחיש ביקוש][מדיניות]. */
type Grid = Record<DemandPreset, Record<SupplyPreset, SupplyScenario>>;

/** מצב ההיצע: תשעת התרחישים, הנבחר, ונקודת הביטול של ההתאמה האוטומטית. */
interface SupplyState {
  /** תרחיש הביקוש הנבחר (מסונכרן מ-demandStore): קובע איזו שורה של תרחישים מוצגת. */
  demandPreset: DemandPreset;
  /** המדיניות שנבחרה בתפריט. */
  active: SupplyPreset;
  /** תשעה תרחישים: לכל תרחיש ביקוש, שלוש מדיניות, כל אחד עם השינויים שהמשתמש עשה בו. */
  scenarios: Grid;
  /** התרחיש הפעיל (= scenarios[demandPreset][active]), לנוחות הסלקטורים. */
  scenario: SupplyScenario;
  /**
   * התרחיש לפני ההשלמה האוטומטית האחרונה, לביטול. לא נשמר ב-localStorage.
   * כל עריכה אחרת מנקה אותו, כדי שביטול לא ימחק עריכות שנעשו אחרי ההתאמה.
   */
  previous: SupplyScenario | null;
  select: (preset: SupplyPreset) => void;
  /** נקרא כשתרחיש הביקוש מתחלף. */
  setDemandPreset: (preset: DemandPreset) => void;
  setFillPriority: (keys: string[]) => void;
  /** מחליף את התרחיש בתוצאת ההשלמה ושומר את הקודם לביטול. */
  applyAutoFill: (s: SupplyScenario) => void;
  undoAutoFill: () => void;
  updateSource: (key: string, patch: Partial<SupplySource>) => void;
  /** Patches several sources in one update (a category slider or checkbox), keyed by source key. */
  updateSources: (patches: Record<string, Partial<SupplySource>>) => void;
  /**
   * משנה כלל של טאב תכנון התרחישים בתרחיש הפעיל. כלל של מקור חשמל כותב מחדש את העקומה של אותו מקור
   * וממלא את הגז מחדש מול totals (הביקוש נטו); שאר המקורות לא משתנים. תמהיל הדלקים לא נוגע בעקומות.
   */
  setPlanParam: <G extends PlanParamGroup>(group: G, patch: Partial<ScenarioPlanParams[G]>, totals: DemandTotal[]) => void;
  /**
   * טוען תרחיש (פתיחה או שכפול) למקום שלו לפי preset ו-demandPreset (בהיעדרם: הנבחרים), ובוחר בו.
   * אם הוא שייך לתרחיש ביקוש אחר, גם הביקוש עובר אליו.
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
  /** Like setPlanParam for several rule groups at once (a group slider): each rule is applied, then gas refilled. */
  setPlanParams: (patches: Partial<{ [G in PlanParamGroup]: Partial<ScenarioPlanParams[G]> }>, totals: DemandTotal[]) => void;
  rename: (name: string) => void;
  /** מחזיר רק את התרחיש הפעיל לערכי הדוגמה שלו. */
  reset: () => void;
}

const initialScenarios = (): Grid =>
  Object.fromEntries(
    DEMAND_PRESETS.map((d) => [d, Object.fromEntries(SUPPLY_PRESETS.map((p) => [p, structuredClone(supplyPresets[d][p])]))]),
  ) as Grid;

/** הרשת עם תרחיש חדש במקום אחד. */
const withSlot = (g: Grid, d: DemandPreset, p: SupplyPreset, s: SupplyScenario): Grid => ({
  ...g,
  [d]: { ...g[d], [p]: s },
});

/** מעדכן את התרחיש הפעיל בשני המקומות, ומנקה את נקודת הביטול (עריכה ידנית). */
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

/** חנות תרחישי ההיצע (נשמרת ב-localStorage, גרסה 3). עוקבת אחרי תרחיש הביקוש הנבחר. */
export const useSupplyStore = create<SupplyState>()(
  persist(
    (set, get) => ({
      demandPreset: useDemandStore.getState().active,
      active: DEFAULT_SUPPLY_PRESET,
      scenarios: initialScenarios(),
      scenario: structuredClone(supplyPresets[useDemandStore.getState().active][DEFAULT_SUPPLY_PRESET]),
      previous: null,
      select: (active) => set((st) => ({ active, scenario: st.scenarios[st.demandPreset][active], previous: null })),
      setDemandPreset: (demandPreset) =>
        set((st) =>
          st.demandPreset === demandPreset
            ? {}
            : { demandPreset, scenario: st.scenarios[demandPreset][st.active], previous: null },
        ),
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
            sources: sc.sources.map((s) => (patches[s.key] ? detachIfEdited(s, sanitizeSourcePatch(patches[s.key])) : s)),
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
      setPlanParams: (patches, totals) =>
        set(
          patchUndoable((sc) => {
            const params = planParamsOf(sc);
            const groups = Object.keys(patches) as PlanParamGroup[];
            const planParams = { ...params };
            for (const g of groups) Object.assign(planParams, { [g]: { ...params[g], ...patches[g] } });
            // The groups are written as per-source rules; each changed power rule rewrites its curve, then gas refills.
            let next = withPlanParams(sc, planParams, groups.map(planGroupSource));
            for (const g of groups) if (isRuleKey(g)) next = applyRule(next, g, totals, { historyUntil: HISTORY_UNTIL });
            return next;
          }),
        ),
      setPlanParam: (group, patch, totals) => get().setPlanParams({ [group]: patch }, totals),
      setScenario: (s) => {
        const st = useSupplyStore.getState();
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
        // ההיצע הותאם לתרחיש ביקוש מסוים: מציגים אותו מולו.
        if (useDemandStore.getState().active !== demandPreset) useDemandStore.getState().select(demandPreset);
      },
      rename: (name) => set(patchActive((sc) => ({ ...sc, name }))),
      reset: () =>
        set((st) => patchActive(() => structuredClone(supplyPresets[st.demandPreset][st.active]))(st)),
    }),
    {
      name: 'energy-dashboard/supply',
      storage: safeJSONStorage,
      // גרסה 4: מקורות חדשים (upgradeSupply ב-merge מוסיף אותם, כבויים).
      // Version 6: build-out rules on the sources (a legacy `planParams` is converted by upgradeSupply in merge).
      // גרסה 5: יחידות SI (פורמט v2) ונתונים כלכליים; התרחישים מגרסאות קודמות מומרים, ו-upgradeSupply משלים.
      version: 6,
      partialize: (st) => ({ active: st.active, scenarios: st.scenarios }),
      // גרסאות קודמות שמרו תרחיש אחד (1) או שלושה (2): הם נכנסים לשורה של הביקוש הבינוני.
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
        // v1 (GW / %) → v2 (SI); תרחיש לא תקין נשמט ו-merge מחזיר אותו לערכי הדוגמה.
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
      // כל תרחיש נבדק בנפרד; תרחיש לא תקין מוחלף בערכי הדוגמה שלו.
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

// תרחיש ההיצע עוקב אחרי תרחיש הביקוש הנבחר.
useDemandStore.subscribe((s, prev) => {
  if (s.active !== prev.active) useSupplyStore.getState().setDemandPreset(s.active);
});
