# Plan: model assumptions on the optimisation tab (LCOE table, carbon-price path, system parameters)

Status: **phases 1 and 2 done (2026-12-07); phase 3 not started.** Phase 2 as built: the shape helpers are in `src/model/carbonShape.ts` (not `lcoe.ts`, which has a Python twin), the path preview is an inline SVG, years of a path are validated to 2000..2100 (not to the model's years), the carbon charge is rebuilt in `solve.py` because tz-osemosys exposes no penalty variable (4.5), and the gear header shows the LCOE at the saved carbon price without the "change" link. The nuclear flip (test 8) builds ~0.24 GW at 2.5× the break-even price, not the several GW the plan guessed: the test checks direction only (`> 0.1 GW` against `< 0.05`). Follow-up (same day): the box is compact (colourful shape pills, chart at the right edge, no presets row, discount rate and reserve factor under the carbon editor) with the fuel prices as a table to its left (three panels: carbon price with the chart under its fields, discount rate and reserve, fuel prices; coal in $/ton, liquid fuels in $/barrel; the technology table lists geothermal, nuclear and fusion under "אחר"), and a fuel price has a base-year and a horizon-year column: `SystemOverrides.fuelPricesEnd` ($/J) makes it change linearly (one `opex_variable` per model year, `fuelPaths` in the effective system, the LCOE's fuel part is the discounted average over the plant's life). Phase 1 reads the default system (sample carbon price 0, discount rate and fuel prices from `energySystem.json`); the break-even carbon price is a flat price from the build year, against the cheapest enabled firm emitting source, both built in the same year. Written 2026-12-07, after the question "why does OSeMOSYS not build nuclear or geothermal?".

## 1. Why

The answer to that question was spread over four places and none of them was visible from the optimisation tab:

- **Nuclear is `enabled: false` in all 9 supply presets.** `build.py` turns that into `capacity_gross_max = 0` for every year.
- **Geothermal is enabled but not competitive.** On the catalogue's sample values its levelised cost is about 72 $/MWh against about 63 for gas.
- **The carbon price is 0 and cannot be edited.** `energySystem.json` has `emissionPenalty: 0`, so gas's ~490 g/kWh costs nothing. Nothing in the UI shows or edits it, and the run request carries only `demand`, `supply` and `runMode`.
- **Per-source parameters are one gear per source.** Cost, start year, cap and build rate are in the ⋯ panel of each source, on the plan tab. You cannot compare sources, and the optimisation tab shows none of them.

Goals:

1. See every source's cost, start year, cap and on/off state in **one table**, next to the run controls.
2. The cost shown is a real **LCOE**, defined precisely (section 3), and it moves with the carbon price.
3. The carbon price is an **editable path that can rise over the years**, not a single number.
4. The system parameters that decide a run (discount rate, reserve margin, fuel prices) are editable too, and are **saved with each run**.

Non-goals (kept out on purpose):

- No change to the dashboard's own engines (`computeSeries`, `planSupply`, auto-fill…). The carbon price affects only OSeMOSYS runs and the LCOE display.
- No change to scenario files. The overrides are model settings, not scenario content.
- No fuel-price paths and no technology learning curves (listed in section 9).

## 2. What exists today (verified in the code)

- `build.py`: `penalty = es.get("emissionPenalty") or 0.0` becomes `{"impacts": [{"id": "CO2", "penalty": penalty × KG_PER_MT / USD_PER_MUSD}]}`, a **scalar** in M$/Mt (= $/t). tz-osemosys types `Impact.penalty` as `OSeMOSYSData.RY` (region × year), so **a per-year penalty is supported by the solver**; only our builder is scalar.
- The penalty is charged on every emission in the model: power plants (`emissionFactor` per J of output), and the combustion of the final-use fuels (`BLD_OilProducts`, `BLD_CleanFuel`, `BLD_Hydrogen`, direct gas). So a carbon price also pushes end-use electrification, not only the power mix.
- `solve.py` reports `objective` and per-year `discountedCost` from `TotalDiscountedCost`, which in OSeMOSYS **includes** the emission penalty. With a carbon price on, the reported cost would silently include a carbon charge (see 4.5).
- `RunRequest` (`api/routes/osemosys.py`) = `{ demand, supply, runMode }`; `runner.py` and `params.py` rebuild the model from the stored request, so a new request field flows to both.
- `RunParametersPanel` / `paramTables.ts` already show the run's system parameters (discount rate, reserve margin, one `emissionPenalty` row), saved with the run in `runs/<id>.params.json`.
- `energySystem.json` is read by `energy_system()` in `build.py` and `data.py` (Python) and by `catalog.ts` / `endUse.ts` / `history.ts` (TS). It stays the **default**; nothing here moves data into the backend.

## 3. LCOE: exact definition

LCOE answers one question: *what does one MWh from a new plant of this type cost over its life, in today's money, at the discount rate the model uses?* It is a **screening estimate**; the solver still decides by marginal system cost (see 3.4).

### 3.1 Formula

For a plant built in year `y0` (the *build year*, default: the later of the base year and the source's `earliestYear`), life `n` = `operatingLife`, discount rate `r` = `system.discountRate`, per **1 W** of installed power:

```
E        = SECONDS_PER_YEAR × CF                                 [J per W per year]   (CF = capacityFactor)
fuel     = fuelPrice[inputFuel] / efficiency                     [$/J of output]      (0 if no inputFuel)
co2(t)   = emissionFactor × carbonPrice(y0 + t)                  [$/J of output]      (emissionFactor kg/J, price $/kg)

            capex + Σ_{t=1..n} (1+r)^-t · ( fixedCost + E · (variableCost + fuel + co2(t)) )
LCOE(y0) = ──────────────────────────────────────────────────────────────────────────────  × 3.6e9   [$/MWh]
                         Σ_{t=1..n} (1+r)^-t · E
```

- Costs are SI per W (`capitalCost` $/W, `fixedCost` $/W/yr, `variableCost` $/J), as stored. No unit juggling except the final `× 3.6e9` (J per MWh).
- Capex is paid at `t = 0`; operating years are `t = 1..n`. No construction period, no decommissioning, no salvage value, no tax (same simplifications as the model's economics).
- **With a flat carbon price this equals the textbook form** `(capex·CRF + fixed)/(8760·CF) + variable + fuel + co2·price`, with `CRF = r / (1 − (1+r)^-n)`; a unit test checks the two agree.
- **A rising carbon price is handled by the sum**, not by an average: later years of the plant's life are discounted, so a price that rises after 2040 raises the LCOE of a 2035 gas plant less than the same price in 2036. This is why the formula is the discounted sum and not the CRF shortcut.
- **Beyond the last year of the price path**, the last value is held flat. The path is defined through the model horizon (2050); a gas plant built in 2035 runs to 2065, so the tail matters and is **shown as an assumption** under the table ("מחיר הפחמן אחרי 2050: קבוע").
- Which CF: the source's `capacityFactor` (the dashboard's yearly CF). For a dispatchable source the model allows up to `dispatchableAvailability` (0.9) but chooses the utilisation itself; the table says "LCOE at CF 55%" so the basis is visible, and the CF cell is editable.
- Sources with `output: none` (storage) get no LCOE (shown as "—" with the tooltip "מספק קיבולת, לא אנרגיה"). Sources with `inputFuel: Electricity` (green hydrogen) are priced on the electricity they use at the system's mean electricity cost, which we don't know before a run, so they show "—" too (first version).

### 3.2 Second number: running cost

An existing plant has already paid for its capex. What decides whether it keeps running as the carbon price rises is its **running cost**:

```
running(t) = (variableCost + fuel + emissionFactor × carbonPrice(t)) × 3.6e9    [$/MWh]
```

The table shows both (LCOE for building, running cost for the existing fleet). For gas the sample values give running ≈ 44 $/MWh at carbon 0, and ≈ 69 at $50/t, and the fleet's retirement or reduced use can be read from it.

### 3.3 Worked example (sample values, build year 2035, `r` = 5%)

Computed with the formula above, `fuel` from `energySystem.json` fuel prices.

| Source | CF | no carbon price | $50/t flat | rising: $25/t in 2030 to $150/t in 2050, flat after |
|---|---|---|---|---|
| PV fields | 19% | 32.8 | 35.2 | 38.2 |
| Wind | 28% | 56.8 | 57.4 | 58.1 |
| **Gas** | 55% | **62.7** | 87.2 | 119.9 |
| **Nuclear** | 90% | **72.1** | 72.7 | 73.6 |
| **Geothermal** | 85% | **72.6** | 74.5 | 77.0 |
| CSP | 35% | 118.3 | 119.7 | 121.5 |
| Coal | 25% | 116.3 | 157.3 | 214.8 |

Reading it: nuclear and geothermal overtake gas at about **$20/t flat** (gas rises by 0.49 $/MWh per $/t; the gap is 9–10 $/MWh). Under the rising path they are cheaper from the mid-2030s. These are LCOE only; the solver also values firm capacity (3.4), which favours nuclear, geothermal and gas over PV and wind.

### 3.4 What LCOE leaves out (stated in the UI)

LCOE ignores **system value**: the capacity credit (firmness) that counts toward the reserve margin, the hourly profile (PV's cheap energy arrives when there is plenty of it), the build-rate caps, `earliestYear`, caps, and the existing fleet's sunk cost. So LCOE explains *most* of why a source is or isn't chosen, not all. The table therefore also shows the capacity credit next to the LCOE, and the post-run "not chosen" list (6.4) names the **hard** reasons (disabled, cap 0, starts after the horizon) separately from the **cost** reason.

### 3.5 Break-even carbon price

For each source costlier than the cheapest competing firm source at the current price path, the tooltip gives the flat carbon price at which its LCOE equals that source's (solved by bisection on the formula; the formula is monotonic in the price). It is shown as "נכנס מעל ~$20/t". Competitor = the cheapest **enabled firm** source (capacity credit ≥ `FIRM_CREDIT_MIN` = 0.5) that is not itself carbon-free, which is gas on the sample data.

## 4. Carbon price path

### 4.1 Data

```ts
carbonPrice: { points: { year: number; price: number }[] }   // price in $/kg CO2eq (SI); the UI shows $/t (× 1000)
```

- Linear between points, **flat after the last point**, **0 before the first** (or the first value held back: a decision for section 9).
- Stored in SI like every other field; `fromUsdPerTonne` / `toUsdPerTonne` live in `model/units.ts` next to the others.
- **Back-compat:** no override means the scalar `energySystem.emissionPenalty` as a flat path (today's behaviour: 0), so existing runs and tests are unchanged.

### 4.2 Editor (in the "system and prices" box)

A small control, not a spreadsheet, with an advanced mode:

- **Shape** (segmented): none · flat · linear rise · yearly % rise · custom points.
- **Fields** for the shape: start year, price at start ($/t), then either "increase per year ($/t)" or "increase per year (%)"; and an optional **cap** ($/t) after which it stays flat.
- A **preview** line chart of the resulting path, 2025–2050 (a small ECharts line, same theme).
- **Custom points**: a row of anchors (2030, 2035, …, 2050, like the capacity tab) editable one by one.
- The shapes only *generate points* (a UI helper, like `setAnchorSmooth` for capacity); points are what is stored, sent and saved.
- Sample presets as buttons, with the value they set in the label (not claims about policy): "0", "$50/t flat", "$25/t in 2030 rising to $150/t in 2050".

### 4.3 Solver mapping

`build.py` writes the per-year value: `penalty = { region: { str(year): price × 1000 } }` (M$/Mt = $/t) for **every model year**, evaluated from the points. Years up to `historyUntil` are held at the dashboard anyway, so the price there only enters the cost accounting. A flat path emits the same numbers as today's scalar (a test compares the generated dict).

### 4.4 Effects to be aware of (documented in the box)

- The price applies to final-use fuel combustion too, so a high price shifts end-use technologies (heat pumps, EVs) within the limits the model already has (`maxAnnualSwitch`, fleet life).
- Existing fleets are priced at running cost (3.2), so a rising path can reduce gas use before its retirement year; `retireYear` is still a hard limit.
- The model's discounting applies to the penalty like any other cost, in the same way LCOE does (consistent by construction).

### 4.5 Cost reporting

`TotalDiscountedCost` includes the penalty. To keep the "discounted cost" KPI meaningful:

- `solve.py` reports **system cost excluding the carbon charge** as `objective` (comparable across carbon prices) and the discounted carbon charge as a separate `carbonCharge` field (M$ → $); the KPI card shows both when the price is non-zero.
- First step of the work: **check in a solve** whether tz-osemosys exposes the discounted penalty as its own variable (`DiscountedTechnologyEmissionsPenalty`); if not, compute it from `emissionsBySource × price(year) × discount factor` in `solve.py`. The tests below decide which.

## 5. System overrides: where they live and how they flow

```ts
// src/schema/index.ts (Zod; mirrored in schema.py, `npm run schema`)
SystemOverrides = {
  discountRate?: number            // fraction
  reserveMargin?: number           // factor (1.45 default)
  carbonPrice?: { points: { year, price }[] }   // $/kg
  fuelPrices?: Record<string, number>           // by commodity, $/J (UI: $/MMBtu, $/GJ, $/kg H2)
}
```

- **Store:** `src/store/modelStore.ts`, persisted through `safeStorage`, **validated with Zod on load** (invalid state falls back to no overrides). It holds only differences from the defaults, so "reset" is `clear()`, and a changed default in `energySystem.json` still reaches anyone who didn't override it.
- **Request:** `RunRequest.system: SystemOverrides | None`. `OptimizePage.submit` sends the store's overrides; `api/client.ts` types it.
- **Builder:** `build_model_dict(demand, supply, run_mode, system=None)` merges the overrides over `energy_system()` in one function (`effective_system`), used by `build.py`, `params.py` and `export.py`, so a run, its saved parameters and the exported YAML all agree.
- **Validation (Pydantic):** `discountRate` 0..0.3, `reserveMargin` 1..3, prices ≥ 0 and finite, years inside the model years, points sorted and unique. A bad request is a 422, not a failed run.
- **Saved with the run:** `params.py` writes the effective values, and the carbon price as a **per-year row table** instead of one `emissionPenalty` row; `paramTables.ts` shows it (and the client type `emissionPenalty: number` becomes a per-year series). A run from before this change shows its single value.
- **Unaffected:** `maxAnnualBuild`, `endUse`, timeslices and profiles stay in `energySystem.json` (editable per source or sector already, or deliberately fixed).

## 6. UI

### 6.1 "Model assumptions" section (optimisation tab, above the Run controls)

A `Disclosure` (rotating triangle, like the log and parameter sections), **closed by default** with a one-line summary in its header: "פחמן: $0 · היוון 5% · 3 מקורות כבויים". Two parts:

**Technology table**, one row per supply source of the active supply scenario, grouped by category (the catalogue's `sourceCategories` order), with a "long-lead only" filter chip (sources with an `earliestYear`: nuclear, geothermal, fusion, CSP, pumped hydro, hydrogen, imports).

| Column | Editable | Writes to |
|---|---|---|
| פעיל (checkbox) | yes | `source.enabled` (through `supplyStore.updateSource`, undoable) |
| שנת התחלה (`earliestYear`) | yes | `source.earliestYear` |
| עלות הון $/kW, קבועה $/kW/yr, משתנה $/MWh, חיים | yes | the economics fields (the gear's `econ()` editors and unit factors, reused) |
| CF, קרדיט קיבולת | yes | `capacityFactor`, `capacityCredit` |
| תקרה GW, קצב GW/yr | yes | `maxPower`, `maxBuildRate` |
| **LCOE $/MWh** | no | computed (3.1), with a bar scaled to the table's range |
| **עלות שולית $/MWh** (running cost) | no | computed (3.2) |

- Edits are the **same fields as the gear**, written through the same store actions, so the gear, this table, the plan tab and the priority tab always agree and Undo works as everywhere else. No second copy of any value.
- Each row shows **status chips**: *כבוי* (with an "הפעל" button), *מתחיל 2035*, *תקרה 3 GW*, *תקרה 0*, *קצב 0*. A disabled row is dimmed and its LCOE is shown struck-through-lighter, since the solver won't use it.
- The LCOE tooltip lists the parts (capex, fixed, variable, fuel, carbon) so a surprising number can be traced. The break-even carbon price (3.5) is in the same tooltip.
- Compact on phones: the table scrolls horizontally with the source column frozen (the same sticky-column approach as the "טבלה" modal), not stacked.

**System and prices box** (right of / under the table):

- Carbon price editor (4.2), with its path preview.
- Discount rate (%), planning reserve factor.
- Fuel prices in friendly units (gas $/MMBtu, LNG $/MMBtu, coal $/t or $/GJ, hydrogen $/kg, oil products $/GJ), converted to SI at the edge.
- Every value that differs from the sample is marked with a dot and has a reset; one "שחזר ברירות מחדל" resets all.
- A note: "ערכי דוגמה. שינוי כאן חל על הרצות האופטימיזציה בלבד" (changes here apply to optimisation runs only).

All numbers recompute the LCOE column live (pure function, memoised on the inputs; no server call).

### 6.2 Plan-tab gear header

Above the gear's tabs: one line with the source's **LCOE and running cost** (at the saved carbon price), its **status chips**, and the capacity credit, so the facts are visible without opening four tabs. Read-only; the carbon price comes from `modelStore`, with a small "מחיר פחמן: $0 ←שינוי" link that opens the optimisation tab's section.

### 6.3 Post-run explanation: "מקורות שלא נבחרו"

Under the run's KPIs, a list of sources with **no build** in the result (installed capacity at the horizon ≤ the base-year fleet), each with **one reason**, checked in this order:

1. כבוי: `enabled` false.
2. תקרה 0 / קצב 0.
3. מתחיל אחרי האופק: `earliestYear` > horizon.
4. מוגבל בתקרה: built up to `maxPower` (this one is in the *chosen* list, flagged "בתקרה").
5. יקר מהשוק: otherwise, with its LCOE vs. the cheapest firm competitor's, and the break-even price.

Reason 5 is a **heuristic from the LCOE table, not a solver dual**, and is labelled so ("הערכה"); a source that LCOE says is cheaper but wasn't chosen gets "ייתכן שערך המערכת (פרופיל, רזרבה) קובע". Reasons 1–3 are exact.

### 6.4 History and parameters

Each run records the carbon-price path, discount rate, reserve factor and any overridden fuel price, shown in "פרמטרי ההרצה", so two runs can be compared by their assumptions. The run list label gets a short suffix when the carbon price is non-zero ("· CO₂ $50/t" or "· CO₂ ↑").

## 7. Changes by file

**Model (TS + Python twin, the repo's rule for calculations):**

- `src/model/lcoe.ts` (new, pure): `carbonPriceAt(path, year)`, `pathFromShape(shape)`, `lcoe(source, system, buildYear)`, `runningCost(source, system, year)`, `breakEvenCarbon(source, competitor, system, buildYear)`, `lcoeTable(supply, system)` (one row per source, with a `basis` object for the tooltip). Tests next to it (section 8).
- `backend/energy_model/lcoe.py` (new): the twin, same function names.
- `src/model/goldens.ts`: add `lcoeTable` for every demand × policy preset at three carbon paths (none, $50 flat, rising), so parity is enforced by `npm run goldens`, `goldens.test.ts` and `test_goldens.py` (1e-9).
- `src/model/units.ts` / `units.py`: `J_PER_MWH` already exists as a display factor; add `fromUsdPerTonne` / `toUsdPerTonne` (price per kg ↔ per t).

**Schema:** `src/schema/index.ts` (`SystemOverrides`, `CarbonPrice`), `npm run schema`, `backend/energy_model/schema.py`.

**Backend:**

- `osemosys/build.py`: `effective_system(overrides)`; the per-year penalty; `build_model_dict(..., system=None)`; `build_model` the same.
- `osemosys/solve.py`: report `objective` without the carbon charge plus `carbonCharge` (4.5); `RunResult` / `client.ts` types.
- `osemosys/params.py`, `export.py`: use the effective system; the carbon price as a per-year table.
- `api/routes/osemosys.py`: `RunRequest.system`; `api/runner.py` passes it through; stored request carries it so reruns and the parameters endpoint see it.
- `api/routes/compute.py` (optional, later): `POST /api/lcoe`, only if a notebook user wants the table; not needed by the UI.

**Frontend:**

- `src/store/modelStore.ts` (new, persisted, Zod-validated; selectors return stable values, per the repo's zustand rule).
- `src/store/useLcoe.ts` (new): `lcoeTable` memoised on the supply scenario object and the overrides, module-level like `useSeries`.
- `src/components/optimize/ModelAssumptions.tsx` (new: the `Disclosure`, summary line), `TechnologyTable.tsx`, `SystemBox.tsx`, `CarbonPriceEditor.tsx` (+ `CarbonPricePreview`), `NotChosen.tsx`; `paramTables.ts` (per-year price, effective values).
- `components/controls/SourceDetails.tsx`: the header line (6.2), reusing the same status-chip component as the table.
- `pages/OptimizePage.tsx`: mount the section, send `system`, show `carbonCharge`.
- `src/i18n/he.ts`: every new string (labels, chips, tooltips, reasons, the LCOE basis text); strings that quote a model constant take it as a parameter (e.g. `FIRM_CREDIT_MIN`, the held-flat note).
- `api/client.ts`: request and result types.

**Docs:** this file; `CLAUDE.md` in the same commit as the code (new files in **Layout**, the `system` request field and the per-year carbon price under **OSeMOSYS**, the new tab section under **optimisation tab**, **Status**, and the entry under **Deferred work** for anything left out).

## 8. Verification (what "make sure it is LCOE" means in tests)

**LCOE correctness (TS and Python, same cases):**

1. **Hand-computed fixture:** a source with round numbers (capex 1 $/W, fixed 0.02, CF 0.5, life 20, r 5%, no fuel, no carbon) equals the closed-form value to 1e-9.
2. **Flat path = textbook CRF form** for every catalogue source at carbon 0, $50 and $200 (the two formulas agree within 1e-9).
3. **Rising path:** a plant with a path rising after its build year has a higher LCOE than the flat path at its first-year price and lower than flat at its last-year price; moving the build year later raises it (monotonic cases).
4. **Held-flat tail:** LCOE of a plant whose life extends past the last point equals the LCOE with the path extended flat by hand.
5. **Break-even:** `breakEvenCarbon` returns a price at which the two LCOEs differ by < 1e-6 $/MWh (bisection converged), and `null` when the source is already cheaper or the competitor emits nothing.
6. **Inputs read, not hard-coded:** the discount rate, fuel prices and carbon path come from the effective system; changing each moves the output.

**LCOE vs. the solver (the real "make sure"):**

7. **Units at the boundary:** a Python test recomputes each source's LCOE **from the model's own parameters** (`params.py`'s table in PJ / GW / $M, i.e. after `CAPEX_FACTOR`, `VAR_FACTOR`, `EMISSION_FACTOR`) and requires equality with the SI formula. This catches a unit slip between what the table shows and what the solver is given.
8. **Behavioural flip (free mode, medium/declared, nuclear enabled):** with the carbon price at 0, nuclear capacity at 2050 is ~0; with a flat price **well above** the computed break-even (e.g. 2.5×), nuclear (or geothermal) is built. A second solve **well below** the break-even (0.4×) builds none. The margins are wide on purpose: the solver also values firm capacity, so the test checks *direction*, not the exact crossing.
9. **Rising path reaches the solver:** the built model dict has a different penalty per year (compared with the generated dict), and a flat path produces the old scalar's numbers exactly.
10. **Cost reporting:** with a price on, `objective + carbonCharge` equals the solver's total objective; with the price at 0, the output is byte-identical to today's (all existing `test_osemosys.py` cases pass unchanged).

**UI / store:**

11. `modelStore`: invalid persisted state falls back to defaults; a reset clears overrides; selectors are stable (no render loop).
12. Table: an edit writes the source through the store action and Undo restores it; the LCOE cell changes when the carbon price changes; a disabled source shows the chip.
13. `RunRequest` 422 on out-of-range overrides; the saved run parameters show the path.
14. Run `npm test`, `npm run lint`, `npm run build`, `npm run goldens`, `npm run test:py`, ruff. Check the visible result in the browser (table, editor preview, 2D layout on a narrow width, RTL), then rebuild and republish the Artifact (CLAUDE.md convention).

## 9. Phases

1. **LCOE + technology table (no backend change).** `lcoe.ts` + Python twin + goldens + tests 1–7; the table with edits, chips, the live LCOE and running-cost columns, and the gear header, reading the **default** system and a flat `emissionPenalty`. This alone answers "why not nuclear" and is read-only with respect to the solver.
2. **Carbon-price path and system overrides.** `SystemOverrides` (Zod, Pydantic), `modelStore`, request field, per-year penalty in the builder, saved parameters, the system box with the path editor and preview, cost reporting (4.5), tests 8–13. This lets the user test nuclear and geothermal from the UI.
3. **Post-run explanation and run labels.** The "not chosen" list, run-list suffix, break-even hints in the table.

Each phase is a merged PR on its own, with `CLAUDE.md` updated in the same commit.

## 10. Open questions and risks

- **Carbon price before its first point:** 0 (a policy that starts in 2030) or held back at the first value? Proposed: **0 before the first point**, so "starts in 2030" is expressible; the "flat" shape puts its first point at the base year.
- **Build year for LCOE:** the table uses the source's own `earliestYear` (or the base year). A selector for "build year" (2030 / 2040 / 2050) would show how the ranking moves; cheap to add, left for phase 3.
- **Existing fleet in the penalty:** with a carbon price the model may reduce gas use or retire plants early only through dispatch, never before `retireYear`; if the user expects early retirement, that is a separate decision (the priority tab already has "retire below merit").
- **Reported cost semantics (4.5):** excluding the carbon charge by default is a choice; the alternative is to keep the objective as the solver's and show the charge as a part of it. Decide when the KPI card is built.
- **Fuel price paths** (gas prices rising or falling) are not in this plan; the table's fuel cost would need the same discounted-sum treatment as carbon, which the formula already supports if `fuelPrice` becomes a path.
- **Learning curves** for PV, storage and others (capex falling by build year) are not modelled; the LCOE uses one capex per source. A build-year selector would be misleading for those sources until they exist; the note under the table says so.
- **LCOE is not the solver's choice rule** (3.4). The risk is users reading the bar as a ranking of what will be built. Mitigation: the basis line under the table, the capacity-credit column beside it, and the exact-vs-estimate split in the post-run list.
- **Defaults are sample values.** The 6–7 $/W capex of nuclear and geothermal is a sample figure; `test_osemosys.py` keeps the samples inside public ranges, and editing them in the table is exactly the point of this work.
