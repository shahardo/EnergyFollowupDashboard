# Development plan: one unified planning tab

Status: **phase 1 (model) done on branch `unified-supply-phase1`; phase 2 (unified tab) done on `unified-supply-phase2`; phase 3 (cleanup) done as audit WP-16: the fuel mix is read from the sources' rules, `ruleMatches`, `planParamsFromRules` and `planParamsOf` are gone.** Written 2026-12-05, after PR #34
(the tabbed three-dots parameter panel) was merged.

### Phase 2 notes (what differs from the text below)

- **Main slider** of a rule channel rescales the whole rule (`retargetRule`: `initial`, `rate`, `total` by the same factor) instead of
  solving `rate` alone, so a rule with a `total` (electricity import) also lands on the target. One undoable store action,
  `setHorizonPower`, serves the channel and the group sliders.
- **Fuel shares** still go through the per-group `ScenarioPlanParams` view; `withPlanParams` gained an `only` list so a fuel edit
  rewrites only the fuel rules (a power rule edited beyond `{base, slope}` would otherwise be lost). A detached rule (points mode) keeps
  its fields and stays detached. `ruleMatches` is no longer used by the UI (phase 3 removes it).
- **Auto-adjust** is not changed: it does not treat rule channels as fixed; a channel it changes is detached ("מותאם").
- **Gas in the limited mode** keeps its row (slider off, ⋯ panel open for `maxBuildRate`); the computed curve is written only by the
  "החלת עקומת הגז על התרחיש" button. A header **ביטול** button (both modes) undoes the last rule / slider / apply edit.
- **KPIs** are in `model/kpis.ts` (UI-only, no Python twin). `/scenarios` opens the plan tab in the limited mode.
- Rule curves are still not capped by `maxBuildRate` (see phase 1 notes).

### Phase 1 notes (what differs from the text below)

- **Measured first, as planned:** with the gas build limit at 1.5 GW/yr two presets fell short: high-reference (down to 92.7%
  energy coverage, 2030–2037, up to 2.2 GW of gas missing) and high-declared (96.5%, 2028–2029, 0.7 GW). Fixed in the policy
  templates (decision A): the reference policy enables **LNG import** (2 GW by 2030, 4 GW by 2035; LNG is not a gas filler, its own
  limit is 1 GW/yr) and the declared policy retires **coal in 2030 instead of 2028**. All 9 presets now cover their demand
  with the limit (`presets.test.ts` checks it). **These two template changes are policy choices: review them.**
- **History years:** the gas filler lets years up to `historyUntil` (2026) follow their need freely (as before) and applies the
  rate after them, instead of "keeping the scenario's own gas curve", which would leave 2026 uncovered.
- **`planParams` stays in the Zod schema, read only:** it is needed to parse an old file; `upgradeSupply` converts it to per-source
  rules and drops it. The per-group `ScenarioPlanParams` also remains as the *view* the scenario-planning tab speaks
  (`planParamsOf` / `withPlanParams`), until phase 2 replaces that tab. `planPresets.json` stays the authoring input of the fit.
- **Fuel rules are shifted one year:** the fuel share is 0 in its start year, so the migrated rule starts at `start + 1`
  (the table in 4.2 omits this); `share · linearShare` is reproduced to 1e-12.
- **`maxBuildRate` caps the gas filler and OSeMOSYS only**, not the rule curves yet: the declared "tested" solar slope (1.5 GW/yr)
  is above solar's 1.2 GW/yr, so capping rule curves would change that preset. Decide with the rule editor in phase 2.
- **Rule `start` is any integer** (residual rules store `start: 0`); a source with no `rule` is in `points` mode.
- Equivalence: with the gas limit off, the regenerated curves of all 9 presets are identical to the old ones (checked), and a
  unit test holds every rule within 1 W of the old formulas.
- Not done in phase 1: the `updateSource` → `mode: 'points'` flip and Undo for rule edits (5.4), `ruleMatches` removal: phase 2.

Merge the two planning tabs, "תרחישי ביקוש ואספקה" (`/`, `PlanPage`) and "תכנון תרחישים" (`/scenarios`,
`ScenarioPlanPage`), into one tab with one supply column, one control per channel, and a switch between
**חופשי** (free supply, today's plan tab) and **מוגבל לביקוש** (supply limited to the electricity / fuels / gas bands,
today's scenario-planning tab).

## 1. Decisions already taken

| # | Decision |
|---|---|
| 1 | One tab replaces both. `/scenarios` redirects to `/`, like `/demand` and `/supply` already do. |
| 2 | The channel set is the union of everything in `catalog.json`: every power source, the three fuel bands (clean fuels, hydrogen, fossil import) and direct gas. The demand column is already the union (11 sectors, transport sub-sectors, 3 carriers) and is reused unchanged. |
| 3 | A segmented control in the supply chart card, **היצע: חופשי / מוגבל לביקוש**, persisted in `uiStore`. It changes how the supply is computed and drawn, and writes nothing to the scenario. |
| 4 | Every channel gets the **same rule set** when rule-based. Residual channels (gas, fossil import, direct gas) are a third mode, "משלים". |
| 5 | The ⋯ three-dots tabbed panel from PR #34 is the one channel editor. Its first tab (הספק) becomes **מסלול**, with a rule / points switch. |
| 6 | KPI cards: net demand, peak demand, **max gas power-plant capacity (GW)**, **cumulative natural-gas use (BCM)**, renewable share. Energy and peak coverage leave the cards. |
| 7 | **Cumulative gas use** is the total BCM from the base year (2025) through the target year (2035) and through the horizon (2050): gas burnt for power plus direct gas. No per-year rate on the card. |
| 8 | **Bottom of the supply column.** חופשי: a coverage panel (energy and peak coverage at the target year and 2050, plus the years that fall short) and the התאמה אוטומטית panel with Undo. מוגבל: both hidden. |
| 9 | In מוגבל mode the **gas filler obeys the gas build rate** (`maxBuildRate`), the same limit OSeMOSYS uses. |
| 10 | The rule's start year counts the rate (so geothermal, fusion and solar 30% / 40% migrate unchanged). Electricity import migrates exactly with a stored `initial = step − rate`; the UI shows "הספק בסוף שנת ההתחלה" instead (section 4.2). |

Defaults taken where the user has not answered yet (change them in section 10 if wrong):

- **A.** The 9 presets are refitted with the gas build limit, and the policy templates are adjusted so no preset falls
  short.
- **B.** "Max gas capacity" is the peak of the gas fleet over 2025–2050, shown with its year as the hint, next to the
  target-year and horizon values.
- **C.** In מוגבל mode a thin warning appears only when a shortfall exists (for example "חסר היצע ב-2031–2033: קצב
  בניית גז") and is absent otherwise.

## 2. Current state (what the code does today)

Facts from the code, so the plan does not rely on the docs alone.

- Both tabs render the same `DemandColumn` and edit the same active supply slot in `supplyStore`.
- `SupplyColumn` (plan tab): per-source horizon-GW slider (`SupplyParams`), `AutoFillPanel`, a comparison line, the
  gap left white. KPI cards: net demand, peak, energy coverage, peak coverage, renewable share.
- `PlanSupplyColumn` (scenarios tab): rule sliders by `planParams` group, curtailed stack (`planSupply`), carrier bound
  lines, a reset button, no KPI cards, no auto-adjust.
- The six rule sources use five different shapes in `ScenarioPlanParamsSchema` ([schema/index.ts:149](../src/schema/index.ts#L149)):
  solar `{base, slope}`, solar30 / solar40 `{start, slope}`, importElectricity `{start, step, stepYears, steps}`,
  geothermal / fusion `{start, rate, rampYears}`, and the fuel shares `{start, share}`.
- `refillGas` ([model/scenarioPlan.ts:83](../src/model/scenarioPlan.ts#L83)) fills the gas curve each year as
  `max(energy gap / (CF·year), peak gap / credit)`, rounded up to 0.01 GW. It has **no build-rate limit**.
- The only gas build limit is `maxAnnualBuild.gas = 1.5 GW/yr` in `energySystem.json`, read by OSeMOSYS only.
- Measured on the committed presets: the fitted gas curves rise up to **3.8–4.1 GW/yr** (reference), 2.7–3.1 (declared)
  and 2.0–2.5 (tested), all above 1.5 GW/yr.
- PR #34 gave every row a ⋯ button and a tabbed panel (`ParamTabs`). A source's panel has הספק (installed GW at 2025,
  30, … 50, re-derived with PCHIP by `setAnchorSmooth`), פרמטר, כלכלה and טרילמה. A sector's panel has ביקוש,
  תתי-מגזרים and שימוש סופי.

## 3. Target design

### 3.1 Layout

```
┌ KPI row: net demand | peak | max gas capacity | cumulative gas BCM | renewable share ┐
├ demand column (unchanged) ┬ supply column ─────────────────────────────────────────────┤
│ chart                     │ chart card: title + view select | policy menu | mode toggle │
│ parameter panel           │ parameter panel: carrier sections > categories > channels   │
│ measures panel            │ חופשי: coverage panel + התאמה אוטומטית                        │
│                           │ מוגבל: nothing (shortfall warning only if there is one)      │
└───────────────────────────┴──────────────────────────────────────────────────────────────┘
```

The mismatch alert from `PlanPage` stays above the KPI row.

### 3.2 Mode semantics

| | חופשי | מוגבל לביקוש |
|---|---|---|
| Stack | each source delivers what its curve gives; the gap stays white | each carrier is cut at its demand (electricity, then fuels, then direct gas); surplus is cut from the top |
| Gas, fossil import, direct gas | ordinary channels with their own sliders and curves | residual channels: computed to fill the remainder, no slider |
| Gas filler | not used | fills the remainder but obeys `maxBuildRate` |
| Demand lines | net-demand line | bound lines for electricity, electricity + fuels, and total ("+ גז = כולל") |
| Comparison line | shown | shown |
| Bottom | coverage panel + auto-adjust | hidden |
| TWh / GW units | electricity only | electricity only (as today) |

Residual gas is **computed, not written**: flipping the toggle never edits the scenario. A "החל על התרחיש" button in the
panel writes the computed gas curve into the scenario if the user wants to freeze it. On the fitted presets both modes
look the same until something is edited.

### 3.3 Channel panel (the ⋯ tabbed panel from PR #34)

The row stays as it is: enable checkbox, main slider, side values, ⋯ button.

- **Main slider = the channel's value at the horizon year** (GW for power channels, share of fuel demand for the fuel
  mixes), in both modes. For a rule channel it solves `rate` exactly: capacity is linear in `rate`, so
  `rate = (target − initial) / ramp(horizon)`. Its side value always shows TWh and GW at the horizon.
- **Tabs for a source:** **מסלול** (new), פרמטר, כלכלה, טרילמה.
  - מסלול has a switch at the top, **כלל / נקודות**. *כלל* shows `start`, `initial`, `rate`, `rampYears`, `total`
    (fuel channels: the same fields in share units, rate in percentage points per year; `initial` is shown as
    "הספק בסוף שנת ההתחלה", see 4.2). *נקודות* is today's six-year
    anchor sliders, unchanged (PCHIP).
  - Editing a point detaches the channel from its rule ("מותאם"). A "החל כלל מחדש" button reattaches it. This replaces
    the `ruleMatches` guess and the "נערך בטאב…" note.
  - Residual channels show "משלים" and the gas build rate instead of the switch.
  - פרמטר gets one new field, **`maxBuildRate`** (GW/yr, optional).
- **Tabs for a sector:** unchanged (ביקוש, תתי-מגזרים, שימוש סופי).
- Group rows keep the aggregate sliders. The solar group scales the `rate` of its three channels.

### 3.4 KPI cards

| Card | Definition |
|---|---|
| Net demand, peak demand, renewable share | unchanged |
| Max gas capacity (GW) | installed GW of the gas-burning sources (`burnsGas`: gas, LNG, gas with CCS) at the target year and the horizon; the hint shows the peak over 2025–2050 and its year |
| Cumulative gas use (BCM) | `Σ` over years from `baseYear` to the target year, and to the horizon, of gas burnt for power (`sourceBcm`) plus direct gas (`fuelGasVolume`); in מוגבל mode the stack after curtailment, in חופשי the gas sources' delivered energy |

### 3.5 Bottom panels (חופשי only)

- **Coverage panel:** energy coverage and peak coverage for the target year and 2050 (the numbers that were cards),
  the gap in TWh / GW, and chips for the years below 100%.
- **התאמה אוטומטית:** the existing `AutoFillPanel`, unchanged. It treats rule-attached channels as fixed and fills
  only "נקודות" channels. A channel it writes to becomes "מותאם". Undo covers every supply edit, including rule
  edits (see 5.4).

## 4. Data model

### 4.1 The common rule

Stored on each supply source, replacing `SupplyScenario.planParams`:

```ts
rule?: {
  mode: 'rule' | 'points' | 'residual';   // 'points' = the stored capacity curve is the truth
  start: number;        // first year with new capacity (rate applies from this year, inclusive)
  initial: number;      // W (power) or fraction (fuels) added in the start year
  rate: number;         // W/yr or fraction/yr
  rampYears: number;    // smoothstep ramp-in of the rate; 0 = immediate
  total?: number;       // cap on what the rule builds (W or fraction); none = unbounded
}
maxBuildRate?: number;  // W/yr; the most the channel can add in one year (rules, gas filler, OSeMOSYS)
```

Rule curve, for year `y`:
`built(y) = (y ≥ start ? initial : 0) + Σ_{t=start}^{y} rate · smooth((t − start + 1) / rampYears)`
(`smooth` is the existing smoothstep; `rampYears = 0` means a factor of 1), then `min(total)` and `min(maxPower)`.
The existing fleet is the source's own base-year capacity, held flat until `retireYear`, and the rule is added on top.
The old `solar.base` field disappears: it was the base-year fleet.

### 4.2 Exact mapping from today's rules

The migration must reproduce today's curves to within 1 W. A golden test enforces it for all 9 presets.

| Today | Common rule |
|---|---|
| solar `{base, slope}` | `start = baseYear + 1`, `rate = slope`, `rampYears = 0`; base becomes the fleet |
| solar30 / solar40 `{start, slope}` | `start`, `rate = slope`, `rampYears = 0` |
| geothermal / fusion `{start, rate, rampYears}` | identical fields |
| importElectricity `{start, step, stepYears, steps}` | `start`, `initial = step − step/stepYears`, `rate = step/stepYears`, `total = steps · step`, `rampYears = 0` (the first year then lands exactly on `step`) |
| cleanFuels / hydrogen `{start, share}` | fuel units: `start`, `rate = share / (horizon − start)`, `total = share` (matches `share · linearShare`) |
| gas, importFossil, gasDirect | `mode: 'residual'` |
| every other source | `mode: 'points'` until the user switches it to a rule; a catalogue default rule (start = `earliestYear`, rate from `maxBuildRate`) is offered |

**Decided (import's `initial`):** the stored `initial` is `step − rate` (0.8 GW for the sample import), because the
rate already counts in the start year. The UI never shows that number. The rule tab's field is **"הספק בסוף שנת
ההתחלה"** (capacity at the end of the start year) `= initial + rate · smooth(1 / rampYears)`, so the user types 1.0 GW
for 2030 and the code stores `initial = 1.0 − 0.2`. Editing the field, `rate` or `rampYears` re-solves the stored
`initial`, so the displayed value stays what the user typed. The same field is shown for every channel (for a channel
with no initial block it is just the first year's increment). The migration therefore stays identical to today's
curves and the golden equivalence test stays strict (1 W).

### 4.3 Where each field lives

- `maxBuildRate`: a source field (SI, W/yr). `energySystem.json`'s `maxAnnualBuild` becomes the **default** the
  catalogue copies into each source (`catalog.json` `defaults`), so the sample values stay in one place and
  `build.py` reads the source's own field.
- `mode` / rule: the supply source, so saved files, the server and OSeMOSYS all see it.
- `uiStore.supplyLimit: 'free' | 'limited'`: persisted UI setting, not in scenario files.

### 4.4 Schema and file compatibility

- Zod: add `rule` and `maxBuildRate` to the source schema, remove `planParams` from the scenario
  ([schema/index.ts:229](../src/schema/index.ts#L229)), then `npm run schema` and mirror in `schema.py`.
- Bump `SCHEMA_VERSION` only if the change is incompatible; `planParams` is optional today, so a file without it
  stays valid. Files **with** `planParams` are converted on load in `upgradeSupply` (TS) and its Python twin
  (`migrate.py` / `data.py`) into per-source rules using the table above.
- Persisted supply state: bump the persist version (currently 5) and migrate with the same function.

## 5. Engine changes (both engines)

All of these go in `src/model/` and `backend/energy_model/` together (`plan.py`, `schema.py`, `data.py`, `migrate.py`,
`fit_presets.py`), as CLAUDE.md requires.

### 5.1 Rule evaluation

Replace `planCapacity` / `planCurve` / `rampCapacity` and the per-group switch with one `ruleCapacity(rule, year,
baseYear)` and `ruleCurve`. Keep `rampCapacity`'s smoothstep. `applyPlanRule(s)` becomes `applyRule(scenario, key)`:
writes the channel's curve (fleet + rule, capped by `maxPower` and `maxBuildRate`). `applyPlanRules` applies every
channel whose mode is `rule`. `ruleMatches` goes away: a channel is on its rule or detached, explicitly.

### 5.2 Gas filler with a build rate

`refillGas(scenario, totals)` gets the rate from the gas source (`maxBuildRate`; no value means today's behaviour).
Let `need[y]` be today's per-year requirement (the `max` of the energy and peak terms, before rounding), `p0` the
base-year fleet, `R` the rate and `H` the last history year (2026, `energySystem.historyUntil`).

1. Years `≤ H` keep the scenario's own gas curve (history lock).
2. **Backward pass:** `p[y] = max(need[y], p[y+1] − R)` for `y` from the horizon down to `H + 1`. Gas builds early
   enough for later needs and never rises faster than `R`. Falls are unlimited (retirement), as in the `tested`
   presets.
3. **Forward cap:** `p[y] = min(p[y], p[y−1] + R)` from `H + 1` up. If the cap bites, the year is a **shortfall**.
4. Round up to 0.01 GW (`roundUpPower`) as today.

The function also returns the shortfall years (and GW), so the coverage panel and the warning use one source. The
function stays pure; the TS and Python versions are line-by-line ports (JS rounding kept: `js_round`, `round_up2`).

### 5.3 Limited-mode supply

`planSupply` keeps its curtailment logic but takes the gas curve from `refillGas` computed on the fly (not stored)
when the mode is **limited**. Rule-attached channels come first in the stack, then other enabled sources, then gas,
as today. Direct gas and the fuel mixes are driven by the fuel rules (share units).

### 5.4 Store

- `supplyStore.setPlanParam` / `setPlanParams` become `setRule(key, patch, totals)` / `setRules(patches, totals)`
  writing `source.rule` and the channel curve, with one `previous` snapshot so **Undo covers rule edits too** (the
  scenario tab had none).
- The main slider on a rule channel calls `setRule` with the solved `rate`.
- `updateSource` on a capacity edit (the points tab) sets `mode: 'points'`.
- `uiStore.supplyLimit` with a persist migration (default `'free'`).

### 5.5 OSeMOSYS

`build.py` reads `maxBuildRate` from the source instead of `energySystem.maxAnnualBuild`, with the same fallback to
the catalogue default. The dashboard and the model then share one limit. Test: `test_osemosys.py` still solves every
preset pair in all three modes.

## 6. Presets and goldens

1. Run the new migration on every `policies/*.json` and `scenarios/*.json`.
2. `npm run fit:supply` with the gas build limit on. **First thing to measure** (before any UI work): for each of the
   9 presets, does gas fall short in any year?
3. If a preset falls short, adjust the policy template (earlier electricity import, solar, geothermal or storage) so
   it does not; `presets.test.ts` already checks every preset covers its demand in every year.
4. `npm run goldens`, then `python -m energy_model.fit_presets --check` and `npm run test:py`.

Expect the gas curves in the presets to change. The numbers on the KPI cards for the presets change with them.

## 7. UI work, by file

| File | Change |
|---|---|
| `pages/PlanPage.tsx` | KPI row (new cards), mismatch alert, the new column; absorbs `ScenarioPlanPage` |
| `pages/ScenarioPlanPage.tsx` | removed; `/scenarios` redirects to `/` in `App.tsx`; `TopBar.tsx` and `he.tabs.scenarios` drop the tab |
| `components/plan/SupplyColumn.tsx` + `PlanSupplyColumn.tsx` | merged into one `SupplyColumn`; shared code (units, series, carrier groups) moves into helpers in `plan/` |
| `components/plan/SupplyParams.tsx` | carrier sections (חשמל / דלקים / גז) > categories > channels; residual rows; solar group slider |
| `components/plan/ModeToggle.tsx` (new) | the **חופשי / מוגבל לביקוש** control in the chart card `controls` slot, next to the policy menu |
| `components/controls/SourceDetails.tsx` | the מסלול tab with the rule / points switch; `maxBuildRate` in פרמטר |
| `components/plan/CoveragePanel.tsx` (new) | the coverage numbers and shortfall chips (חופשי only) |
| `components/plan/ShortfallAlert.tsx` (new) | the thin warning in מוגבל mode, only when `refillGas` reports a shortfall |
| `components/plan/kpis.ts` (new, pure) | `gasCapacityKpi`, `gasCumulativeBcm`, so the numbers are unit-tested |
| `store/uiStore.ts` | `supplyLimit`, persisted |
| `store/supplyStore.ts` | rule actions and Undo, as in 5.4 |
| `store/usePlanSeries.ts` | `usePlanSupply` takes the mode; shared memo stays module-level |
| `io/csvExport.ts` | one supply CSV that includes the mode's series |
| `i18n/he.ts` | all new strings (mode names, tab name, KPI labels, chip text, warning, rule field labels) |

Conventions to follow: Zustand selectors return stable values; the Hebrew strings go only in `he.ts`; sliders use
`CenteredSlider`; code comments are in English; touched Hebrew comments are translated.

## 8. Phases

Each phase is its own PR and leaves `main` green (lint, test, build, python, docker).

### Phase 1: model (no UI change)

Tasks: common rule in both engines; `maxBuildRate` on the source and the catalogue default; gas filler with the
build limit and shortfall output; `planParams` migration (TS and Python, files and persisted state); schema and
`zod-schema.json`; `build.py` reads the source's `maxBuildRate`; presets refitted; goldens regenerated.

Acceptance:
- Migrated rule curves equal today's within 1 W for all 9 presets (test).
- No preset falls short with the 1.5 GW/yr gas limit (test); if one must, it is listed and agreed before merging.
- `refillGas` unit tests: rate respected, early build for a later need, free decline, history years untouched,
  shortfall reported when demand outgrows the rate.
- `npm run goldens`, `npm run test:py` and `fit_presets --check` all pass; OSeMOSYS solves every pair.

The old tabs keep working in this phase (they read the converted data through thin adapters), so the PR can ship
alone.

### Phase 2: unified tab

Tasks: merged `SupplyColumn`, mode toggle, carrier-grouped parameter panel, the מסלול tab, new KPI cards, coverage
panel, auto-adjust shown in חופשי only, shortfall warning in מוגבל, `/scenarios` redirect, tab removal, CSV.

Acceptance:
- Toggling the mode on an unedited preset changes no band (both modes agree on fitted presets).
- Editing a rule channel updates the chart at once in both modes; editing a point shows "מותאם"; "החל כלל מחדש"
  restores the rule curve.
- In מוגבל mode gas never rises faster than `maxBuildRate`; a forced shortfall shows the white gap and the warning.
- Auto-adjust and the coverage panel are absent in מוגבל mode and present, with Undo, in חופשי mode.
- The cumulative gas card equals the sum of the yearly CSV values (test on `kpis.ts`).
- Units, view selector, detail level and shared Y scale behave as on the old tabs; works embedded (no `confirm()`,
  no downloads in the iframe path).

### Phase 3: docs and cleanup (done, audit WP-16)

Done: `planSupply` / `fuelShares` read the fuel sources' rules (`fuelRulesOf`), `setFuelBand` writes them (undoable), `ruleMatches`, `planParamsFromRules`,
`planParamsOf`, `planGroupSource`, `setPlanParams` and the Python `rule_matches` / `plan_params_from_rules` / `plan_params_of` are removed, and a scenario with
missing rules gets the policy's explicitly (`upgradeSupply`, `fill_missing_rules`). Kept: `rulesFromPlanParams` / `withPlanParams` (the fit, old files, v1).
The original task list:

Tasks: update CLAUDE.md (layout, scenario planning / plan sections, status, deferred-work items 1 and 2 marked done,
the version / persist numbers), `docs/ARCHITECTURE.md` if it describes the two tabs, remove dead code
(`planCapacity`, `ruleMatches`, the old `PlanParamGroup`), rebuild and republish the Artifact as CLAUDE.md requires.

## 9. Tests

- `model/scenarioPlan.test.ts`: rewritten for `ruleCapacity` and the mapping equivalence; keep the "stack never exceeds
  demand" test for limited mode.
- `model/kpis.test.ts` (new): max gas capacity, cumulative BCM for 2025–2035 and 2025–2050 on a small hand-built scenario.
- `data/presets.test.ts`: coverage in every year, `maxPower`, and gas rise ≤ `maxBuildRate`.
- `store/presetStores.test.ts`: persist migration, mode persistence, Undo after a rule edit.
- Python: `test_goldens.py`, `test_schema.py`, `test_osemosys.py`, and a `refill_gas` test mirroring the TS one.
- Manual in the browser: all three units groups, both view selectors, both modes, an `.xlsx` import, save / open of
  a v2 file with and without `planParams`, a narrow screen.

## 10. Risks and open items

| Risk / item | Handling |
|---|---|
| The gas build limit makes some fitted presets fall short | Measured first in phase 1; adjust the policy templates (decision A) |
| Schema change touches ~20 files in both engines and saved files | Exact-mapping tests; `planParams` files still open (converted on load); persist version bump |
| Import's stored `initial = step − rate` is unintuitive | Decided: the UI field is "הספק בסוף שנת ההתחלה" (`initial + first-year increment`), and the stored `initial` is solved from it; see 4.2 |
| Fuel channels use the same rule in share units | Verified against `fuelShares` (`share · linearShare`) in the mapping test; the unit label switches by carrier |
| Residual gas computed on the fly may differ from the stored curve after hand edits | The "החל על התרחיש" button writes it; the panel says when they differ |
| Auto-adjust changes rule channels | It skips them; a channel it writes becomes "מותאם" |
| Open: "max gas capacity" meaning | Default B above; confirm |
| Open: shortfall warning in מוגבל | Default C above; confirm |
| Open: gas build limit applies only to `gas` | LNG and gas with CCS are not fillers today; their `maxBuildRate` still limits their rules |
| Out of scope | the priority tab's "apply" on the server, hourly profiles, Playwright tests, the peak-demand modelling decision in CLAUDE.md |
