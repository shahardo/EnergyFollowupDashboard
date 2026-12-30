# CLAUDE.md

Guidance for Claude (and humans) working in this repository.

> **Keep this file current.** Update it in the same commit as any significant change:
> a new feature or screen, a change to the data schema or file format, a new dependency,
> a change to the folder structure, the commands, or the conventions below.
> Update the **Status** section whenever a roadmap phase item lands.

## What this is

A Hebrew/RTL dashboard for planning Israel's energy system: demand by sector → supply by source → execution
tracking. The dashboard is static and runs entirely in the browser; an **optional Python server** (`backend/`) adds a
reference Python engine, saved scenarios and background **OSeMOSYS** optimisation runs on a model generated from the
dashboard's own data (laid out like [osemosys_israel](https://github.com/shahardo/osemosys_israel), and exportable to it),
and is hosted on Google Cloud Run (Hugging Face made Docker Spaces paid in 2026). **All data is in base SI units** (J, W, kg, m³, $, fractions); only the UI, CSV
and KPIs convert to TWh / GW / Mtoe / BCM / Mt / %. The full design is in
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) (in Hebrew); this file covers how the code
is actually organised.

## Commands

| Command | Purpose |
|---|---|
| `npm install` | Install dependencies (Node 22) |
| `npm run dev` | Dev server at http://localhost:5173 |
| `npm test` | Vitest unit tests (`src/**/*.test.ts`) |
| `npm run coverage` / `npm run coverage:py` | The same tests with a coverage summary (`@vitest/coverage-v8`, `pytest-cov`; `coverage/` is gitignored and not linted). A report only, no threshold; CI prints both summaries in its log. Baseline (vitest 5, all of `src/` counted): TS statements 45%, branches 42%, functions 37% (the components have no DOM tests; `src/model` is far higher; the figures before the vitest 5 bump, 41% / 86% / 66%, counted differently) |
| `npm run lint` | ESLint |
| `npm run build` | Typecheck (`tsc -b`) and production build to `dist/` |
| `npm run typecheck` | Typecheck only (`tsc -b --noEmit`; covers `src/`, `scripts/` and `vite.config.ts`) |
| `npm run preview` | Serve `dist/` locally |
| `npm run import:demand` | Rebuild the 3 demand presets from the demand-model workbook `data/demand-model-for-bi.xlsx` (then `fit:supply`, `goldens`) |
| `npm run fit:supply` | Regenerate the 9 supply presets from `src/data/policies/` (run after editing a policy or a demand preset) |
| `npm run goldens` | Rewrite `backend/tests/goldens/*.json` (TS engine outputs for every preset pair) after changing a calculation |
| `npm run schema` | Rewrite `backend/tests/zod-schema.json` after changing a Zod schema (then mirror it in `backend/energy_model/schema.py`) |
| `npm run api` | The Python server at http://localhost:8000 (needs `backend/.venv`: `python3.12 -m venv .venv && .venv/bin/pip install -c constraints.txt -e ".[dev]"`; **Python must be 3.11 or 3.12**, `requires-python` is `<3.13` because `highspy==1.14.0` / `pandas<3` / `h5py` have no wheels for newer versions; on Windows `py -3.12 -m venv .venv`, `.venv\Scripts\pip`); `npm run dev` proxies `/api` to it |
| `npm run test:py` | pytest (ruff: `cd backend && .venv/bin/ruff check . && .venv/bin/ruff format --check .`) |
| `python -m energy_model.fit_presets [--check]` | (in `backend/`) the Python twin of `fit:supply`; `--check` = byte-identical to the committed presets |
| `python -m energy_model.osemosys.export --demand medium --policy declared --out <dir>` | (in `backend/`) write the generated OSeMOSYS model in osemosys_israel's layout (`osemosys_data_yaml/israel_energy_model.yaml` + README) |
| `cd backend && uv pip compile pyproject.toml --extra dev --python-version 3.12 -o constraints.txt --no-header` | Regenerate `backend/constraints.txt`, the exact version of every Python package (runtime + dev); the Dockerfile and the CI python job install with `-c constraints.txt`; run `npm run test:py` after it |
| `cd backend && uv pip compile pyproject.toml --extra dev --python-version 3.11 -o constraints-3.11.txt --no-header` | Regenerate `backend/constraints-3.11.txt`, the same for the CI python job's Python 3.11 entry (the 3.11 set differs from the 3.12 one, so each Python version has its own file); regenerate both together |
| `docker build -t energy-dashboard .` | The server image (listens on `$PORT`, default 7860); deployed with `gcloud run deploy --source .` |

CI (`.github/workflows/ci.yml`) runs lint, test, and build, a **python** job (ruff, `fit_presets --check`, pytest
including real OSeMOSYS solves) and a **docker** job (builds the image from the repo root and smoke-tests it on
`PORT=8080`; fails when the health check never answers) on every push to `main` and every PR (the python job runs on Python 3.11 and 3.12, each with its own constraints file; `.github/dependabot.yml` proposes weekly npm, pip and Actions updates), and deploys `dist/` to GitHub Pages on push to the repo's **default branch** (built
with `VITE_API_URL = vars.API_URL`, so Pages can use the server). `deploy-cloud-run.yml` deploys to Google Cloud Run after
CI passes on the default branch (a running deploy is never cancelled; `STATE_BUCKET` reaches the script through `env:`, and the health step fails when a bucket is set but `stateMirror` is not true or `stateRestore` is `failed`; Workload Identity Federation; repo variables `GCP_PROJECT`, `GCP_REGION`,
`GCP_WIF_PROVIDER`, `GCP_SERVICE_ACCOUNT`, `STATE_BUCKET`; secret `run-token` in Google Secret Manager;
skipped without `GCP_PROJECT`; one-time setup in `deploy/cloud-run/SETUP.md`; only the deploy job gets `id-token: write`, the Workload Identity provider accepts only `refs/heads/main`, and every action in both workflows is pinned by commit SHA with its version in a comment: `test_deploy.py` checks this, so update a pin by SHA, not by tag). `main` is the primary branch
and should be set as the default in the repo settings.

## Stack

React 19 + TypeScript 6 + Vite 8 (rolldown) · Mantine 9 (UI, RTL via `DirectionProvider`) · ECharts 6
(`echarts-for-react`, tree-shaken through `echarts/core`) · Zustand 5 with `persist` · Zod 4 ·
`browser-fs-access` · React Router 7 (`HashRouter`) · ExcelJS (demand workbooks; loaded on demand, its own chunk) · Vitest 5 · ESLint 10 · `@fontsource-variable/heebo` (the UI font, bundled: no Google Fonts request, works in the Artifact) · `@types/node` (a direct devDependency, for the tests' `node:fs`: as an optional peer of vite / vitest it is not installed everywhere, which broke `tsc -b` on Windows).
Backend: Python 3.12 · FastAPI + uvicorn · Pydantic 2 · tz-osemosys 0.4.1 (linopy) + HiGHS (`highspy`) ·
google-cloud-storage (state mirror) · pytest + ruff. Docker (one image: Node build stage → Python runtime, port `$PORT`, default 7860) on Google Cloud Run.

## Layout

```
src/
  schema/index.ts        Zod schemas = the single source of the data types (z.infer)
  data/                  catalog.json + catalog.ts: the shared sector / sub-sector / source catalogue (dashboard key ↔ OSeMOSYS
                         demand commodity + end-use `kind`, or technology id + `output`; split sectors with their parent and shares;
                         also read by the Python backend; each source has a display `category`, ordered by `sourceCategories`;
                         each source also carries the channel's static data: `defaults` (label, renewable, CF, credit, economics, earliest / realistic start year: every
                         scenario source starts from them), sample `trilemma` scores and `potentialGW`; catalog.ts: sourceCategories, categoryOf, topSectorOf, sectorOfCommodity,
                         withChannelDefaults; endUse.ts: the end-use defaults of a sector's kind, endUseValue / withEndUse for the sector gear); energySystem.json: the rest of the OSeMOSYS input (timeslices, profiles,
                         fuel imports, fuel blends, end-use technologies per kind, discount rate, reserve margin, emission penalty);
                         scenarios/*.json: preset scenarios (sample values) as ScenarioFile JSON: demand-low/medium/high
                         and 9 GENERATED supply-<demand>-<policy>.json; scenarioPlan.ts (planPresets: rule params per policy, the authoring input of
                         the fit; withPlanParams: write a `ScenarioPlanParams` as per-source rules, for the fit, `upgradeSupply` and the v1 migration only; scenarioYears); history.ts (HISTORY_UNTIL); trilemma.ts (trilemmaScores / defaultMaxPower read from the catalogue, scoreFor falls back to `other`; weightPresets,
                         defaultWeights for the priority tab); policies/supply-<policy>.json: the 3 policy templates they are fitted from (only what a
                         policy varies per source: `key`, `enabled`, `capacity`, `retireYear`, `maxPower`; the rest is merged in from the catalogue); baseline.ts (demandPresets, supplyPresets[demand][policy],
                         baselineDemand = medium, baselineSupply = medium/declared, baselineProjects);
                         upgradeSupply.ts / upgradeDemand.ts (bring older saved scenarios up to a preset's lists; both use
                         mergeByBaseline.ts: add missing items, stable sort into baseline order)
  model/                 Pure calculation engine — NO React, NO stores
    units.ts             SI constants (SECONDS_PER_YEAR, J_PER_TWH, W_PER_GW, J_PER_TOE, KG_PER_MT, M3_PER_BCM, J_PER_M3_GAS),
                         energyOf (W × CF × SECONDS_PER_YEAR), display converters toTWh/fromTWh, toGW/fromGW, toMtoe, toBCM, toMt, toPct/fromPct
    years.ts             yearRange (re-exports SECONDS_PER_YEAR)
    math.ts              clamp, linearShare (0..1 ramp), POWER_STEP (1e7 W = 0.01 GW), roundUpPower / roundPower (never -0), roundEditedPower (the slider / anchor rows: 0.01 GW, but 1 MW under 0.1 GW so a MW-scale source keeps its size), round2, lerpSeries (the one linear interpolator, explicit before-the-first-point mode; Python `lerp_series`) and sumByYear (the one per-year sum), pchip (ignores non-finite points)
    series.ts            computeDemandSeries (sectors → gross → measures → net) and computeSeries (+ supply, gap):
                         the whole chain, used by useSeries and the fit script
    demand.ts            sectorEnergy, sectorTotalEnergy, subSectorEnergy, seriesAt, projectDemand, demandTotals, peakFromEnergy
    supply.ts            interpolateCapacity, sourceCapacity, computeSupply, setCapacityAt, scaleCapacityFrom (slider: scales
                         every anchor from SCALE_FROM_YEAR = 2030 to the horizon by new/old horizon value)
    measures.ts          rampShare, applyMeasures, netTotals (energy efficiency + energy saving)
    sliderRange.ts       centeredRange (slider range with the base value exactly in the middle)
    constants.ts         FIRM_CREDIT_MIN (firm-source threshold), REPORT_EPS (twin: backend/energy_model/constants.py)
    gap.ts               computeGap
    kpis.ts              gasFleet / peakGasFleet (installed GW of the gas-burning sources), cumulativeGasBcm (gas burnt for power + direct gas), kpiYears (the KPI cards' years)
    fuel.ts              factorOf / factorsOf (a source's efficiency, emission factor and whether it burns gas: its own fields, else the fallback tables for an old file or an unknown key), sourcePrimaryEnergy, sourceGasVolume, sourceCo2, fuelRatios (per year, per J of electricity: primary energy, gas m³, CO₂ kg), fuelGasVolume / fuelCo2 (fuels used directly)
    carriers.ts          projectNonElectric (non-electric demand per sector: base × growth − electrifyOffset × added electricity),
                         measureNonElectric (same measures as electricity), fuelRulesOf / fuelShares / fuelSupplyPoints (clean / hydrogen / fossil: read straight from the two fuel sources' rules)
    rules.ts             the common build-out rule (`SourceRule` on a supply source): ruleCapacity (initial + rate from the start year, smoothstep
                         ramp, capped by total), rulesFromPlanParams (the legacy per-group `ScenarioPlanParams` → rules, for presets, old files and v1 only; there is no mapping back),
                         fuelBandRule / fuelBandOf / fuelShareAt (a fuel band is a linear ramp from its start year to its share at the horizon: the slider's two
                         values and the share in a year, read from the rule), POWER / FUEL / RESIDUAL key lists
    scenarioPlan.ts      ruleCurveOf, applyRule / applyRules (write rule curves into a supply scenario, gas fills the rest), fillGas / refillGas
                         (the gas filler: obeys the gas source's `maxBuildRate` after the history years, returns the shortfall years),
                         planSupply (the limited mode's chart data, curtailed at demand)
    autofill.ts          fillGreedy (the one greedy step: energy by fillPriority, then peak firm-first), autoFill,
                         autoFillYears, autoAdjust (fill + proportional scale-down), topUpEveryYear (fills gaps left between anchors);
                         autoFill / topUpEveryYear take optional { startYear } (no new build in a source before it)
    priority.ts          normalizeWeights, meritScore, rankSources, existingFleet, effectiveStartYear / startYearsFor, startRangesOf / capsOf (a scenario's start ranges and caps),
                         idealSupply (the priority tab's ideal curve),
                         mixMetrics (energy-weighted mix scores + emissions per year)
    groups.ts            SeriesGroup / GroupLeaf, flattenGroups (collapsed group = one band, expanded = its items in shades),
                         groupBy, groupTotal, isExpandable (two detail levels in the charts)
    trilemma.ts          TrilemmaScore, axisPoint, trianglePoints, trilemmaHue, feasibilityColor
    pyramid.ts           groundPoint, project (orthographic: yaw about a pivot + pitch above the horizon; DEFAULT_VIEW = YAW 20°,
                         PITCH atan ½), viewDir, normalizeYaw, clampPitch (0..80°), buildPyramid (faces, culling, yaw-relative light)
    lcoe.ts              LCOE of a supply source (docs/OPTIMISE-ASSUMPTIONS-PLAN.md §3): lcoe (discounted sum over the plant's life: capex at t = 0,
                         then fixed + energy × (variable + fuel + CO₂ price of that year), per discounted energy; equals the textbook CRF form for a
                         flat carbon price), runningCost (no capex), breakEvenCarbon (bisection against the cheapest enabled firm emitting source),
                         lcoeTable (one row per source: LCOE, parts, running cost, break-even, or `unavailable` for storage / green hydrogen),
                         carbonPriceAt (a path of $/kg points: 0 before the first, linear, flat after the last), fuelPriceAt (a fuel's price in a year: its optional `fuelPaths` entry, else the flat base-year price; the fuel part of an LCOE is the discounted average over the plant's life). Python twin `energy_model/lcoe.py`;
                         in the goldens at three carbon paths (none, $50/t, rising). A screening estimate: the solver decides by marginal system cost
    carbonShape.ts       The carbon-price editor's helpers (UI only, no Python twin): `pathFromShape` (none / flat / a straight ramp between two years (`ramp`, the start price also holds from the base year up to the start year) / rise per year (`linear`) / yearly-% rise with an
                         optional cap → yearly points), `anchorYears` / `setAnchorPrice` (the custom-points row), `carbonSummary`, `samePath`
    landUse.ts           landFootprint, computeLandUse (land per source and year, m²; improving footprint), landTotalAt (total + PV part)
    projects.ts          PROJECT_STATUSES, parseDate/formatDate, expectedProgress, projectStatus, projectedEnd, assignLanes, channelProgress, tasksDueBy, channelTargets
  store/                 Zustand stores (demand, supply (also the rule actions: setRule, setHorizonPower, attachRule / detachRule, setFuelBand for the fuel mix; Undo), projects, ui, compare, priority: weights, options, edited trilemma
                         scores and caps; useScoreOf) + useSeries (derived data, memoised at module
                         level on the two scenario objects, so every caller shares one computation); usePlanSeries (useNonElectric, usePlanSupply,
                         same module-level memo: each cache holds one entry, so it assumes one caller pair, the active scenarios; `usePlanSupply(false)` / `useLimitedSupply(false)` compute nothing,
                         so a mode computes only its own supply)
  theme/                 Two looks, switched in the ⚙ modal ("מראה האתר": שטוח / סגול; `uiStore.look`, persisted (ui store version 2: a stored look from version 1 was only the old default and is dropped), default **violet** (`DEFAULT_LOOK`); `theme/look.ts`: `LOOKS`, `applyLook` puts it on `<html data-look>` before the
                         first paint (`main.tsx`), `activeLook` for the chart code). **Flat** = the original "Paper & Ink" (warm paper page, teal accent, no shadows on controls, 4px stone slider track);
                         **violet** = "Soft Violet" (lavender page, raised cards, violet accent with pink / mint highlights, mint pill buttons, gradient sliders, folder tabs with a 6px page strip under the sticky bar,
                         a title chip). `tokens.css` holds the CSS variables of both looks and both colour schemes (`:root` = flat, the fallback; `:root[data-look='violet']` overrides; dark variants of each): `--page`, `--surface`,
                         `--surface-sunken`, `--hairline`, `--ink`, `--ink-dimmed`, `--accent` (+ `-hover`, `-tint`), `--accent-2` / `--mint` / `--mint-2` (violet highlights; the accent itself in flat), `--tab-idle`, `--track`,
                         `--grid-line`, `--brand-grad`, shadows `--shadow-card` / `-button` / `-inset` / `-thumb` / `-seg` (the units selector's active button) / `-pop` / `-popup` (flat: none on buttons and groups), slider tokens
                         (`--look-slider-size`, `--slider-track`, `--slider-fill`), `--header-gap` (0 flat) and `--main-pt` (the main area's top padding). A rule that differs in structure sits next to its base rule in the
                         CSS module as `:global(:root[data-look='violet']) .x { … }` (TopBar tabs / header strip / title chip / embossed groups, ModelAssumptions source tiles); the base is the flat rule.
                         `theme.ts`: `themeFor(look)` / `resolverFor(look)` (the Mantine `createTheme` of each look: accent palette, radii, Paper / Button (pill, `button.module.css` = the mint gradient) / Select / Modal / popup
                         defaults, the slider class names; the violet resolver points Mantine's text / dimmed / body / default-button variables at the tokens, the flat one keeps Mantine's own), chosen in `Themed` in `main.tsx`.
                         Chart chrome (`themeColors` / `tooltipStyle` in `echartsCore.ts`, which take the look from `activeLook()`; also the Gantt's box fill, bar track and band tint) follows the same values; a change of look
                         remounts the page content (`App`: `key={look}` on the error boundary) so the canvas charts are drawn again. Data colours (`palette.ts`) and the icons are the same in both looks. CSS modules use the
                         variables, not Mantine grays or hex.
  utils/format.ts        fmt, fmtPct, ltr (LTR isolate), escapeHtml (for ECharts tooltip HTML); notify.ts (`notifyError`: the one red-notification helper, text from `describeError`); omit.ts (typed `omit(obj, ...keys)`)
  io/                    scenarioFiles.ts (save/open/validate, isAbort, safeFileStem/safeFileName), useScenarioActions.ts (UI wiring),
                         demandWorkbook.ts (the demand-model workbook format: row → sector rules `targetOf`, `applyDemandRows`,
                         `demandRows`, `parseDemandSheet`; pure), demandWorkbookFile.ts (.xlsx read / write through ExcelJS),
                         csvExport.ts (pure CSV builders), xlsx.ts (readSheets / writeSheet through ExcelJS, loaded on demand), runsTable.ts (the runs list as rows, parseRunNames), download.ts (file or dialog),
                         exportDialog.ts (state of the "copy text / save image" dialog used when embedded)
  components/
    charts/GroupToggles.tsx  GroupToggles (legend list under a chart without a panel: priority, optimisation; one line per group, a triangle opens its item names below),
                         useGroupBands (groups → bands under the shared expand state)
    charts/              StackedAreaChart, GanttChart (energy-sources Gantt with a KPI box per source; both: ref → toPng; the Gantt's option is composed from `charts/gantt/`: `buildBackgroundSeries`, `buildKpiSeries`, `buildTaskSeries`, `buildTooltip` over one `GanttCtx`, types and constants in `ganttTypes.ts`), ChartCard (title, `controls`
                         slot, CSV/PNG/טבלה, compare chip; the chart goes in as children), palette, echartsCore.ts (ChartHandle,
                         themeColors, BASE_OPTION, textWidth with the page font read once, useChartPng)
    charts/patterns.ts   striped canvas fill (reduction band, Gantt progress)
    charts/legend.ts     splitLegend, legendTextCap (two-row legend under the chart, no scrolling)
    charts/hover.ts      stackBands, pickHovered (which band / line is under the pointer: bolds its tooltip row)
    charts/scale.ts      niceAxisMax (round axis top + interval), seriesMax (highest drawn point); sharedScale.ts: SharedScaleProvider +
                         useSharedScale (charts with the same unit inside one provider share the Y-axis top)
    controls/            ItemIcon (the small coloured icon tile in front of a parameter row's name: the glyph of a source, supply category, sector or carrier looked up by `iconKey`, from `optimize/SourceIcon` / `SectorIcon`, else the plain colour square; `CenteredSlider` and `SummaryRow` take `iconKey`; also used by GroupToggles (`iconKeyOfGroup` in `model/groups.ts` strips a group key's namespace), the trilemma / pyramid card header, the priority ranking table and the auto-adjust include list; the Gantt's KPI box draws the same tile as a canvas image: `charts/gantt/iconImage.ts` `iconDataUrl`, SVG data URL with resolved colours, rendered through a detached React root, not `react-dom/server`; the in-canvas ECharts legends keep plain colour symbols), CenteredSlider (+ .module.css, useSingleGear: one open panel per list; the row's ⋯ three-dots button (horizontal when closed, rotating to vertical when open), a light-gray rounded rectangle, opens a very light gray outlined panel with Collapse's gradual transition; while open the button is the panel's square corner tab, and the panel is pulled up 4px (`.details` margin-top) so its top outline lies under the button: no seam), ParamTabs (+ .module.css: the tabs of that panel, real outlined tabs on one line; a single tab means no tab bar), inputs.tsx (numOr, ColorSquare),
                         Disclosure (+ .module.css: a collapsible section behind a rotating-triangle handle),
                         Slider.module.css (global slider style: flat 4px track, accent fill, round white thumb with an accent ring),
                         SectorDetails (panel content, in tabs: ביקוש (base value, curve, efficiency, load factor), תתי-מגזרים (sub-sector growth) and, for sectors whose carrier mix the model chooses, שימוש סופי (the end-use technologies per carrier); tabs with nothing in them are left out), SourceDetails (panel content, in four tabs: הספק (the installed GW at 2025, 30, … 50: a fixed row per 5-year year, `setAnchorSmooth` on edit: sets that year and re-derives the stored anchors between the visible years by a monotone cubic (PCHIP, `pchip` in math.ts: no overshoot) through the six values (UI helper, not in the Python engine); dimmed when interpolated; no add / remove), פרמטר (CF, credit, cap, retire / start years), כלכלה (economics, also for OSeMOSYS) and טרילמה (scores and feasibility): every per-channel parameter), AutoFillPanel, ProjectEditor,
                         GroupCell (+ .module.css: a group row (half width, `HalfRow`) with its items indented below in two columns; SummaryRow: a row without
                         a slider); GroupLevelControl (a panel's collapse-all / expand-all dots), DetailDot;
                         Disclosure.tsx also exports DisclosureHandle (bare triangle) and DisclosureToggle
    plan/                demandSeries.ts (useDemandChart: the demand chart's series for both tabs: sectors / carriers view, fuel scope),
                         demandGroups.ts (demandGroups, topSectors, demandGroupKeys), supplyGroups.ts (sourceCategoryGroups, categoryTotals,
                         supplyCarrierGroups, supplyStack (the supply chart's stack, shared by the free and limited charts), supplyGroupKeys), demandBounds.ts (the dashed electricity / electricity + fuels bound lines, shared by both supply charts), DemandParams / SupplyParams (the grouped parameter panels),
                         SupplyColumn (the supply chart card with the free / limited switch: SupplyChartFree, SupplyChartLimited, ModeToggle; SupplyParams + FuelRows; CoveragePanel, ShortfallAlert), DemandColumn (chart + parameter panel each; both columns share their rows through CSS subgrid, `planColumns.module.css`: row 1 = the chart card (so the two chart cards are always the same height), row 2 = the panels below, one column under 75em; the preset Select, ScenarioSelect.tsx, and the
                         view Select, ViewSelect.tsx (see "View selector"), sit in the
                         chart card's title row, between the title and CSV/PNG/טבלה, with a ScenarioSwatch instead of the chevron; ScenarioSelect's width is computed from its longest name, the open list is wider; ChartCard's header is a grid (`ChartCard.module.css`, the card is a container): title | controls | טבלה / CSV / PNG on one row, and when the card is too narrow (container query: 31rem, 39rem with `wideControls`, the supply card's switch + select) the controls drop to a row under the title + buttons, so the buttons never wrap alone),
                         unitSeries.ts (unitInfo, ratioOf, useUnitFactor, modeNote), MeasuresPanel
                         (efficiency/saving sliders: demand-scenario values, in the demand panel under the sectors)
    trilemma/            TrilemmaCard (inline SVG: 3 axes, 25/50/75/100% grid, score triangle, "יישימות:" + bar),
                         PyramidCard (3D pyramid: the score triangle as base, height = feasibility, ticked height axis),
                         parts.tsx (shared: GRID, pts, strokes, CardHeader, AxisLabel, FeasibilityLine), trilemma.module.css
    layout/              TopBar (+ .module.css: one row = title, tabs, controls at the far left on a white bar with a hairline; on phones the tabs
                         drop to their own row; the tabs are folder tabs: the active one has the page's colour with a 3px accent bar on top and merges into the content below, the idle ones are recessed (`--tab-idle`); the sticky header (`.header`, violet look only, wide screens) carries a `--header-gap` (6px) strip of the page colour under the bar, so scrolling content never touches the tabs (the main area's top padding is reduced by the same amount); in the violet look the title has a violet-to-pink chip (`::before`); a tab click navigates inside a React transition, highlights the clicked tab at once and puts `body.busy` (wait cursor) while the new page renders; `controls/busy.ts` `withBusyCursor(fn, minMs?)` does the same for the scenario menus, the ⋯ panels, the Disclosure sections / group triangles, the detail-level dots, the units buttons, the energy-unit menu, the supply channel enable checkboxes and the free / limited switch: cursor on, `BUSY_LEAD_MS` (70 ms) so the browser shows it before the render blocks the thread, then the change under `flushSync`, and the cursor stays on at least `BUSY_MIN_MS` (250 ms); Collapse openers pass `minMs = COLLAPSE_MS`),
                         UnitsControl (+ .module.css: units grouped אנרגיה | חשמל | גז | פליטות), ActionsModal (+ `actionParts.tsx`: ActionHeader / Card / PairRow, and `ServerCard.tsx`: the server card) (⚙: save/open/compare/duplicate/reset cards), icons (inline SVG),
                         KpiCard, ExportDialog, ConfirmBody (the confirm dialog body for reset / delete), ErrorBoundary (+ errorReset.ts: the fallback for a render error: Hebrew message, reload, and
                         "reset saved data" with an inline confirm that removes `PERSISTED_KEYS` (every persisted store key and its `/backup`, except the api token; a test checks the list against the
                         stores' `name:` fields); wraps `<Routes>` in App (reset when the route changes) and the optimisation tab's result charts (reset when the run changes); the only `console.error` in `src/`)
  components/optimize/   RunPanel (the run on display, in the same tinted accent-edge panel as ModelAssumptions: name + status badge, then RunLog, RunParametersPanel and, once the run is done, RunResultsPanel: the third panel, "תוצאות ההרצה", a table per measure (installed GW / generated TWh / emissions Mt: a row per source + a total row; final energy in the page's energy unit: a row per carrier; the same series the charts draw) with every 5th year and a "כל השנים" toggle, CSV with all years; `resultTables.ts` builds it, `ParamTableView.tsx` draws it and the parameters panel's tables). The panels of this tab (`Disclosure` with `durationMs`, ModelAssumptions) animate with `PANEL_COLLAPSE_MS` (450 ms, `controls/busy.ts`), slower than the plan tab's gears (`COLLAPSE_MS`, 250 ms), RunLog (live solver output, displayLog; open / closed is controlled by the page), RunParametersPanel + paramTables.ts (the run's model parameters; its table is styled like TechnologyTable: row borders only, small right-aligned headers and values, sticky first column, `width: max-content` so a small table is not stretched, the technologies table's titles on two lines (the unit goes below the name); the per-year tables (demand, carbon price) show every 5th year and the last, `DISPLAY_YEAR_STEP` / `yearIndices` in paramTables.ts, while the CSV keeps all years; the first column of the demand, technologies and fuels tables has a line icon + colour edge per row (`RowLabel.tsx`: `SectorIcon.tsx` for sectors and end-use technologies, `SourceIcon` for supply sources, fuel imports and blends; `ParamTable.rowIcons`), and RunsManager (the manage-runs modal: staged names + Save / Cancel, CSV / Excel export of the list and name import, see below),
                         ModelAssumptions (the "הנחות המודל" section above the run controls: its own tinted panel with an accent edge; the header row summarises carbon price,
                         the emissions target (when set), discount rate and the number of disabled sources, under it a grid of source icons (`SourceGrid`: lit = enabled, dim gray = disabled, a click toggles
                         `enabled` through `supplyStore.updateSource`, the same field as the table's checkbox) that is always shown, and the body (closed by default) below),
                         SourceIcon (a line glyph per catalogue source key, `hasSourceIcon`; used by the grid and the technology table's first column), TechnologyTable (headings may wrap to three lines, so the initial-power, start-year, CAPEX, OPEX, marginal-cost and break-even columns are narrow (compact inputs, 6px side padding); the table is `width: max-content`; every source of the active supply scenario in one table, grouped by catalogue category except that geothermal, nuclear and fusion are listed under "אחר":
                         on/off, initial power (the source's base-year fleet in GW, `interpolateCapacity` at the base year; an edit writes the capacity points through `setInitialPower` = the gear's first power row, so it detaches a rule like any point edit), start year, economics, CF, credit, cap, build rate, all written through `supplyStore.updateSource` = the same fields as the
                         plan tab's gear, plus the computed LCOE with a bar, marginal (running) cost, a tooltip with the LCOE parts, and "פעיל ממחיר פחמן" = the break-even carbon price in $/t: 0 when the source already costs no more than the cheapest enabled firm emitting source, "—" when no price gets it there),
                         SourceStatus (status chips: off / starts YYYY / cap / cap 0 / rate 0; shared with the gear header),
                         SystemBox ("מערכת ומחירים", above the table: the fuel import price table on the left at full height; on the right two rows of bordered panels, stretched to fill the row up to the fuel table (`Panel grow`): row 1, right to left, the carbon price panel (shape pills and entry fields, the SVG preview of the path
                         below them) and the emissions-target panel ("יעד פליטות"); row 2 the carbon removal (CDR) price panel and two narrow panels with their two fields on two lines each: "פרמטרי מערכת" (discount rate and "רזרבה" = the reserve factor) and the natural-gas limits (wrapping on a narrow screen). The fuel price table: per fuel its base-year price and its horizon-year price, in the units people quote (gas $/MMBtu, coal $/ton at 25 GJ, liquid fuels
                         $/barrel at 6.1 GJ, hydrogen $/kg; `J_PER_TONNE_COAL`, `J_PER_BARREL` in units.ts); a horizon price that differs from the base one is a linear change
                         between them; a value that differs from the sample has a dot that resets it, "שחזר ברירות מחדל" resets all; next to it two Excel icon buttons export a workbook with two sheets and import one back (sheet 1 = the box's values, `io/systemWorkbook.ts`: `systemRows` / `parseSystemRows`, columns name / key / item / value / unit in the units the box shows (the two gas limits are rows `gasAnnualMax` / `gasTotalMax` in BCM/y and BCM, an empty value = no limit), a full snapshot: the import replaces the overrides through `modelStore.setOverrides`, values equal to the sample are dropped, unknown rows are counted, an out-of-range value rejects the file; the buttons are disabled when embedded (the Artifact can't download, and the optimisation tab needs the server); fuel display units are in `data/fuelUnits.ts`; sheet 2 = the technology table, `io/technologyWorkbook.ts`: `technologyRows` / `parseTechnologyRows`, one row per source of the active supply scenario with on/off, initial power (GW in the base year; `technologyRows(sources, baseYear)` / `parseTechnologyRows(rows, sources, baseYear, horizonYear)`, a blank cell leaves the fleet alone), start year, CAPEX, OPEX, life, CF, credit, cap, build rate in the table's units (`data/technologyFields.ts`, shared with `TechnologyTable`); the import recognises each sheet by its columns, changes only the fields that differ through `supplyStore.updateSources`, a blank start-year / cap / rate cell clears the field, unknown keys and bad cells are counted; `writeSheets` in `io/xlsx.ts` writes several sheets)),
                         CarbonPriceEditor (a compact row of colourful pills for the shape (`CarbonPriceEditor.module.css` gives them back Mantine's per-colour variables, since the violet look's global `filled` / `light` button rules would otherwise paint them all mint / violet): none / flat / "עלייה קווית" (start year + price, end year + price) / "עלייה במחיר" (price + yearly increase, optional cap) / yearly-% rise (+ optional cap) / custom anchor
                         points every 5 years; the shapes only generate the points that are stored; no presets row: "עלייה במחיר" starts from the old "rising" sample), DraftNumber (a number field that
                         keeps half-typed or out-of-range input in a draft, so an invalid value never reaches the store)
                         src/store/modelStore.ts: `useModelStore` = the user's overrides (`SystemOverrides`: discountRate, reserveMargin, carbonPrice path in $/kg,
                         fuelPrices $/J in the base year, fuelPricesEnd $/J in the horizon year), persisted + Zod-validated, only the differences from energySystem.json
                         (a value typed back to the sample, a horizon price equal to the base-year price, a flat-0 path, an unknown fuel are dropped; an unchanged
                         edit keeps the same object), `overridesForRun` (undefined when empty);
                         src/store/useLcoe.ts: the table at the system's assumptions (sample values + overrides), memoised on the supply scenario and the overrides objects;
                         src/data/lcoeSystem.ts: `defaultLcoeSystem` (discount rate, fuel prices and flat `emissionPenalty` from energySystem.json), `effectiveLcoeSystem`
                         (the same merge as the server's `effective_system`; a fuel with a horizon price gets a linear `fuelPaths` entry), `sampleSystem`, `FUEL_COMMODITIES`
  components/priority/   PriorityControls (WeightsPanel, OptionsPanel), RankingTable (editable scores / feasibility / caps)
  pages/                 PlanPage (KPI cards, demand + supply side by side; /demand, /supply and /scenarios redirect here; in the main bundle) and the tabs loaded on first visit through `React.lazy` + `Suspense` in App.tsx: PriorityPage (/priority; its ideal curve waits 150 ms after a weight changes), TrackingPage,
                         TrilemmaPage (/trilemma, 2D or 3D by `uiStore.trilemmaView`; /pyramid switches to 3D and redirects there)
  i18n/he.ts             Every user-visible string
  api/client.ts          The optional server's client (health, auto-adjust, scenarios, OSeMOSYS runs); base = VITE_API_URL or same origin; the read calls
                         take `{ signal }` (an abort by the caller is an `AbortError`, `isAbortError`; a timeout is an `ApiError`); the status is checked before the body is parsed, so an HTML 502 page is an
                         `ApiError` with its status (not a SyntaxError) and `health()` answers null at once; `api/errorText.ts` `describeError` turns an `ApiError` into a Hebrew sentence (`he.server.errors`)
  api/schemas.ts         Zod schemas of every server answer (Health, Run, RunResult, RunLog, RunParameters, ScenarioMeta, AutoAdjustResult); the client parses each response with its
                         schema (a mismatch is an `ApiError` 502 naming the bad field) and the client's types are `z.infer` of them; `api/fixtures/` has a real run result and parameters
                         (trimmed, captured from a backend solve) that the schema tests parse; AutoFillPanel falls back to the browser's auto-adjust when the server's answer is invalid
  pages/optimize/        latestOnly (the "newest request wins" guard: `begin()` aborts the previous request, `cancel()` on unmount), useRunPolling (polls the run on
                         display: one request at a time, aborted when the run changes or the page unmounts; after a failure it waits longer each time, `backoff.ts` 1 s → 10 s, and gives up after 8 in a row:
                         `stalled` + `reconnect()`, shown above the run panel; `sameRun` keeps the old object when a poll changed nothing); `logLines.ts` (the solver output as the last 5,000 lines: `appendLog`
                         splits only the new chunk, `\r`-rewritten lines at their last state; RunLog has its own backoff and reconnect button); OptimizePage's show / open / history Select go through
                         one `latestOnly`, and the submit watch and request end with the page
  store/linkStores.ts    linkStores(): the explicit demand → supply preset link (idempotent, returns an unlink function)
  store/apiStore.ts      Server status (checked once on load), the run token and the `demo` option (persisted); `isDemoActive` = the option is on and the server is not online
  api/demo.ts            Demo data for debugging the optimisation tab without a server (own chunk, loaded on demand): the same calls as the server's run routes (list, get, log from an
                         offset, parameters, result, submit (ends at once), cancel, rename, delete) answered from a small in-memory list of runs (done, done with a carbon price, failed), built
                         from the trimmed real-solve fixtures in `api/fixtures/` stretched to every year 2025..2050 (`expandRows`); `client.ts` `setDemoApi` switches the run calls to it
                         (`apiStore.syncDemo`); the ⚙ modal's last checkbox "הצגת טאב האופטימיזציה גם בלי שרת (נתוני דמה)" sets `apiStore.demo`, the tab and its route show, and the page
                         has a yellow banner saying the data is sample data
  pages/optimize/useOsemosysSeries.ts the optimisation tab's derived series (per source / carrier, groups, bands, the scenario's comparison lines); runText.ts (statusText, describeRun, runLabel)
  pages/OptimizePage.tsx The "אופטימיזציה" tab (/optimize, only when the server answers)
backend/                 The Python server (see "Python backend" below)
  energy_model/          Python engine: core, demand, supply (+gap, series), fuel, plan (carriers + scenario rules), autofill,
                         priority, landuse, lcoe (1:1 ports of src/model), data (reads src/data JSON), schema (Pydantic mirror of Zod),
                         jsjson (JSON.stringify-compatible writer), fit_presets, constants
  energy_model/          units (SI constants), migrate (v1 → v2 files, twin of src/io/migrateV1.ts)
  energy_model/osemosys/ build (the model from scenarios + catalog + energySystem.json), solve (results in SI; stage lines to stdout),
                         params (the model's parameters as tables, saved with each run), export
  api/                   main (FastAPI app, serves dist/; VERSION read from the package metadata), deps (settings from env, token check, the `get_store` / `get_runner` / `not_found` helpers the routes use), store (JSON files + GCS bucket mirror),
                         runner (queued solves in child processes), routes/ (compute, scenarios, osemosys)
  tests/                 test_goldens (parity with TS), test_schema, test_engine, test_lcoe, test_osemosys, test_system_overrides, test_api, test_deploy; goldens/, zod-schema.json
docs/examples/         a sketch and two sample scenario files (kept out of the docs root; see its README)
data/demand-model-for-bi.xlsx  the demand-model workbook the demand presets are built from (scripts/import-demand-workbook.ts)
Dockerfile, .dockerignore, .gcloudignore (keep the two in step), deploy/cloud-run/SETUP.md, scripts/ (version.mjs: the app
                         version, see "Version and build stamp"; export-goldens.ts,
                         export-schema.ts, fit-supply-presets.ts)
```

## Data flow

`DemandScenario` → `projectDemand` → `demandTotals` ─┐
`SupplyScenario` → `computeSupply` ──────────────────┴→ `computeGap` → charts + KPI cards.
`useSeries()` in `src/store/useSeries.ts` runs this chain and memoises it on the two scenarios.
**Two levels of efficiency, by design.** (1) *Per sector:* `SectorDemand.efficiencyRate`, an annual improvement of that sector's own
technology (e.g. more efficient cars), applied as `(1 − rate)^t` in `sectorEnergy`; the gear's "התייעלות שנתית". (2) *National:*
`measures.efficiency` (and `saving`), a policy effect (e.g. green building codes) reached at the horizon and ramped linearly, applied on
top of the sector's own. The two multiply and are not duplicates; the demand presets set both: the sector rates (0.5%/yr for residential,
commercial and their heat sectors, 0.3%/yr for industry and industrial heat; electricity only) and the national measures (low 10%/10%,
medium 7%/7%, high 3%/3%).
Between demand and supply sit the **demand reductions** (`model/measures.ts`): energy efficiency and
energy saving, each a % reached at the horizon and ramped linearly from the base year; both cut
energy and peak, combined multiplicatively `(1 − e)(1 − s)`. `useSeries().totals` is **net** demand
(used by the gap, auto-fill and KPIs); `grossTotals` / `measured` hold the gross and the breakdown.
The demand chart stacks gross sector demand and draws the reductions as a striped band at the top of the stack
(net → gross, its own ECharts stack; under the stripes a light tint of each layer's colour, so the sectors show
through; efficiency dark blue `#1864ab`, saving amber `#e67700`, 2px dashed separators) with a dashed
net-demand line. A checkbox in the measures panel (`uiStore.reductionBold`, persisted, default on) switches the stripes
to very light and faint (`reduction.faint`; the net line stays strong). The supply chart draws only a solid
net-demand line and leaves the gap unfilled (white).

Key formulas (SI): `peak[W] = E[J] / (SECONDS_PER_YEAR × loadFactor)`; `E[J] = P[W] × CF × SECONDS_PER_YEAR`;
`firm[W] = P × capacityCredit` (SECONDS_PER_YEAR = 8760 h × 3600 s). Total peak demand is the **sum** of sector peaks (conservative:
it assumes the sector peaks coincide). The S-curve reaches the same horizon value as `exp`,
with its inflection at `sMidYear`.

**Auto-fill** (`model/autofill.ts`): at anchor years every 5 years (plus the horizon), first close
the energy gap walking `fillPriority` (sources with CF > 0), then the peak gap: firm sources
(`capacityCredit ≥ FIRM_CREDIT_MIN = 0.5`) first, low-credit ones only after. Each source is capped
by its optional `maxPower` (also when its base capacity rises after an earlier addition: the carried addition shrinks). Built capacity never shrinks between anchors; values round **up** to 0.01 GW
so no gap is left. A disabled source that receives capacity is enabled with only the added capacity.
The supply store keeps one `previous` snapshot (not persisted) for undo; any other edit of the active scenario clears it,
so Undo never discards edits made after the adjustment. The UI has no reordering: sources are
ticked in a two-column checkbox list, and a newly ticked source joins the end of `fillPriority`. The panel always
starts collapsed (`autofillOpen` is not persisted); while collapsed its header shows a ▶ button (triangle
pointing left, right after the title, on its left) that runs auto-adjust without opening it. Notifications skip changes under 0.05 GW.
The UI runs **auto-adjust** ("התאמה אוטומטית", `autoAdjust`): `autoFill` first, then at every anchor year
where supply energy exceeds demand, all enabled sources are scaled by one factor
`k = max(demandTWh / supplyTWh, peakGW / firmGW)` (≤ 1; ignored above 0.999), so energy matches demand
without dropping below 100% peak coverage. k is interpolated between anchors; values round up to 0.01 GW.

**Yearly demand series and the demand workbook** (`SectorDemand.series` / `SubSector.series`, `io/demandWorkbook.ts`):
a sector or sub-sector may carry a yearly `series` of `{ year, electricity, fuels, gas }` (J). Then its value in a year is
the series, linear between points and flat outside them (`seriesAt`), times the growth curve of a unit base, so
`growthRate` / `curve` / `efficiencyRate` become an adjustment on top (0 = the file as is; the slider shows it signed, the
gear's base TWh is disabled); fuels and gas come from the sector's series times `(1 + nonElectric.growthRate)^t`, with no
`electrifyOffset` (the series already holds the electrification). A sector with sub-sectors on series has its own series
= their sum; OSeMOSYS splits its fuels / gas by the sub-series ratio (`sub_fuel_share`). **The demand presets come from the
demand-model workbook** (`data/demand-model-for-bi.xlsx`, sheet "Demand for BI": long format, one row per Sector / Sub
Sector / Domain / Sub Domain / Engine / Fuel / Year, Hebrew label columns, values in TOE): `npm run import:demand` maps
each row to a sector (`RULES` in `demandWorkbook.ts`: household / commercial / industrial heating → the heat sectors,
general public services → commercial, West Bank → pa, taxis + buses + passenger trains → public transport, trucks + cargo
trains → freight, special vehicles → `transportAgri` ("רכב מיוחד וחקלאי"), aviation and shipping → the new
`transportAviation` / `transportShipping` sub-sectors (catalogue `kind: fixed`, no switching)); fuels: electricity,
natural gas / CNG / LNG → gas, solar (on-site) ignored, everything else → fuels. Medium = the workbook's gross
demand; low = growth −0.5 pp/yr; high = +0.5 pp/yr. The reductions are kept on top of the workbook: measures low 10% / 10%,
medium 7% / 7%, high 3% / 3%, and the sectors' yearly efficiency rates (`SECTOR_EFFICIENCY` in the import script:
residential, commercial and their heat sectors 0.5%/yr, industry and industrial heat 0.3%/yr; electricity only). A workbook
imported in the UI resets the covered sectors' growth and efficiency rates to 0 (the file as is). AI / data centres is not in the
workbook and keeps its parametric sample. The catalogue's transport shares are the workbook's base-year shares.
The presets are checked against the workbook in `demandWorkbook.test.ts`. **Import / export in the UI:** the ⚙
modal's "ביקוש מקובץ Excel" card (plan tabs) imports a workbook into the active demand slot (sectors it covers get
series, others are kept, sub-sectors an older scenario lacks are added; a notification lists what matched / was kept /
was ignored (rows with an empty or invalid Year / Value are left out and counted: `parseDemandSheet` returns `{ rows, skipped }`; a workbook with no demand sheet is a `NoDemandSheetError`, any other read error keeps its reason); dropping an .xlsx on the window does the same) and exports the active scenario in the same format (gross
demand per sector or sub-sector and carrier, TOE, rows that map back to the same keys; a sector the rules don't know goes
under Sector "Dashboard" with its key as Domain). Embedded, the export shows CSV text instead. OSeMOSYS: the base year's
reserve margin is 0 (it is the existing fleet, no new build), the planning reserve applies from the next year.

**Comparison** (`store/compareStore.ts`): a demand and/or supply scenario loaded from a file
("טען תרחיש להשוואה" in the menu) and drawn as a dashed blue total line. It never affects the
main calculation. Loading it doesn't touch the active scenario's save handle.

**Scenario presets** (`data/baseline.ts`, `demandStore`, `supplyStore`): demand has three presets
(`low` / `medium` / `high`); for **each** of them there are three supply policies (`reference` = business as usual /
`declared` = stated policy / `tested` = net-zero), each fitted so that its demand is fully met (energy and peak) in
every year: 9 supply presets. A `Select` in each chart card's title row (its chevron replaced by a small recessed glossy
"LED" rectangle, `ScenarioSwatch`; in the open list it sits at the left of each option; colours `demandPresetColors` / `supplyPresetColors` in `palette.ts`, also shown in the list) picks the demand preset / the policy (it replaced
the name box). The supply store follows the demand store's `active` (`src/store/linkStores.ts`: `linkStores()` subscribes demand → `setDemandPreset`, called once from `main.tsx`; importing a store registers nothing, so a test that needs the link calls it), so switching
demand keeps the policy and shows its version for the new demand.
Demand store: `active`, `scenarios: Record<DemandPreset, …>`; supply store: `demandPreset`, `active`,
`scenarios: Record<DemandPreset, Record<SupplyPreset, …>>`. Every slot keeps its own edits (persisted), and `scenario`
is the active slot, kept in sync by `patchActive`, so `s.scenario` selectors work as before. `reset()` restores only
the active slot; `setScenario` (open / duplicate) writes to the slot named by the file's optional `preset`
(and `demandPreset` for supply, which also switches the demand), else to the active one. Persist versions: demand 6 (state from
before the workbook presets with their reductions drops its scenarios and starts from the current presets, keeping `active`;
earlier: 3),
supply 6 (5 → 6 only moves `planParams` onto the sources, through `upgradeSupply` in `merge`; older supply state goes into the medium-demand row; 3 → 4 only adds the new sources through `upgradeSupply`),
projects 4 (a version-3 list is kept and gets the sample tasks of sources that have none). Slider centres come from the active preset. Presets
carry no `demandScenarioRef`, so the mismatch warning doesn't fire.
**Supply presets are generated**: `scripts/fit-supply-presets.ts` (`npm run fit:supply`) takes each policy template, writes
`planPresets[policy]` onto its sources as per-source `rule`s (`withPlanParams`) and runs `applyRules` against each demand's net
totals: the six rule sources (PV fields `solar`, rooftop PV, agro-PV, electricity import, geothermal, fusion) get their rule curves
(yearly points, capped at `maxPower`), the other sources keep the template curves, and gas fills the rest (`fillGas`, energy and
peak) **without rising faster than its `maxBuildRate` (1.5 GW/yr) after `historyUntil`**; every preset must cover its demand with
that limit (to make the high-demand ones fit, the reference policy enables LNG import: 2 GW by 2030, 4 GW by 2035, and the
declared policy retires coal in 2030, not 2028). `src/data/presets.test.ts` checks every preset covers its demand every year and
stays under `maxPower`. Don't hand-edit `scenarios/supply-*.json`; edit `policies/` (what a policy varies) or the catalogue's `defaults` (what a channel is) and re-run.

**Legends** (`StackedAreaChart`): two plain ECharts legends under the plot (first `ceil(n/2)` names, then the rest).
The chart width is tracked with a ResizeObserver (rounded down to 8px steps, so resizing doesn't rebuild the chart every pixel); text is measured in the legend's font and labels that would make a
row wrap are truncated to a common cap (`legendTextCap`), with the full name in the legend tooltip.

**Two detail levels** (`model/groups.ts`, `uiStore.expanded`): every demand / supply chart and parameter panel shows
groups first, each with a triangle handle (`DisclosureHandle`) that expands it; an expanded group's chart bands are drawn
in shades of its colour (`shadesOf` in `palette.ts`). The expand state is one persisted list of namespaced keys shared by
every tab: `sector:<key>` (demand main sector), `dcarrier:<c>` (demand carrier), `cat:<category>` (supply category),
`scarrier:<c>` (supply carrier). Demand, sectors view: the main sectors (no catalogue `parent`; the heat sectors fold into
their parents) expand to "<sector> (חשמל) / (דלקים) / (גז)" + the split child (transport: its sub-sectors' electricity + fuels;
this replaced the old "split transport" checkbox). Demand, carriers view: electricity / fuels / gas expand to each main
sector's share. Supply, sources view: the catalogue categories (gas, coal, solar, wind, geothermal, storage, nuclear,
fusion, electricity import, hydrogen, fuel imports, other; a one-source category is just that source); on the scenario
tab the fuel bands form a `scarrier:fuels` group. Supply, final-energy view: electricity → categories, fuels → clean /
hydrogen / fossil, direct gas. Panels: a group row keeps an **aggregate slider**: demand shifts every growth rate in the
group by the same percentage points (mean shift vs. the preset at the centre; `demandStore.updateSectors`); supply scales
every enabled source's horizon GW by one factor and has an "enable all" checkbox (`supplyStore.updateSources`); the
scenario tab's solar group scaled the three solar slopes (gone with the legacy per-group view). Gas (demand) and fuels / gas
(supply, plan tab) are summary rows: gas grows with the fuels rate, the fuel mix is set on the scenario tab. Panel layout: every top-level row (a group or a single item) gets its own line, one under the other, held to half the
width (`HalfRow`) so its slider is as short as the items'; an expanded
group's items open below it, indented, in two columns (`GroupCell`; `columns={1}` when the items are groups themselves,
as under the supply חשמל row in the final-energy view). Each panel's title row ends (left) with "רמת פירוט:" and two dot
buttons (`GroupLevelControl`, dots from `controls/DetailDot.tsx`, shared with the top bar): the small dot collapses all of
that panel's groups, the medium one expands them (`uiStore.setExpandedKeys`, only that panel's keys: `demandGroupKeys` /
`supplyGroupKeys`, or the scenario tab's solar group); the matching button is highlighted, neither when mixed. The priority
and optimisation charts have no panel, so `GroupToggles` sits under them: each group on its own line (colour + name), and opening its triangle lists the item names indented below, like the panels. CSV / טבלה exports stay per item.

**Shared Y scale**: `PlanPage` wraps the demand + supply charts in `SharedScaleProvider`. Each
`StackedAreaChart` reports its `seriesMax` under its unit and uses `niceAxisMax` of the largest one with the same unit
(`yAxis min 0 / max / interval`), so both charts have the same top. Charts in different units (BCM / tCO₂eq supply vs.
the demand chart in שעט"ן) keep their own scale; a chart outside a provider (the priority tab) scales itself.

**View selector** (`components/plan/ViewSelect.tsx`, passed as `ChartCard`'s `titleControls` — right next to the title, not
in the `controls` slot where the preset `ScenarioSelect` sits, so it stays close instead of floating off with the
`justify="space-between"` gap): every demand chart's title is just "ביקוש לפי:" and every supply chart's "אספקה לפי:",
followed by a small `Select` instead of a fixed title suffix, its width computed from the longest option's text
(`textWidth` from `echartsCore.ts`) so it isn't wider than it needs to be. Demand (`uiStore.planView`, default `carriers`):
**מגזר** (per-sector stack) or **מקור אנרגיה**
(collapses to the electricity / fuels / gas carrier bands, `carrierColors`, as `useDemandChart`'s `view='carriers'` already
did). Supply (`uiStore.supplyView`, default `sources`): **ערוץ אספקה** (today's per-source stack) or **אנרגיה סופית** (the
same three carrier bands, summed on the fly in `SupplyChartFree` / `SupplyChartLimited` — not a stored series). Both settings
are persisted and shared by every tab (every chart), so picking a view in one chart shows it in the
matching chart elsewhere too; there is no separate "תצוגה" control in the top bar.

**Units** (`uiStore.units`, default `toe`, top-bar `UnitsControl`, plan tab; charts only, CSV/sliders/KPIs stay TWh/GW): a radio group in one
light embossed panel (`.embossed` in `TopBar.module.css`, now a flat white box with a hairline, also on the "פירוט" control) holding four group boxes, each with its caption inside above its buttons, right to left: **אנרגיה** (שעט"ן, orange), **חשמל** (TWh/y, GW, GWeff, blue), **גז**
(BCM, teal), **פליטות** (tCO₂eq, grape); captions and button text use the category colour (`--unit-*` in `UnitsControl.module.css`).
`twh` energy, `gw` installed GW vs. peak, `gweff` effective (firm) GW = installed × capacity credit vs. peak (`isPowerUnits` in `uiStore` covers both), `toe` final energy in million שעט"ן (Mtoe), `bcm` gas burnt for power and `co2`
lifecycle emissions in million tCO₂eq (each source's `emissionFactor`, kg per J, IPCC AR5 medians as sample values; `DEFAULT_EMISSION` in
`model/fuel.ts` is only the fallback for a source without one: storage and electricity import 0, unknown keys 0).
`model/fuel.ts`: gas volume = `energy / efficiency / J_PER_M3_GAS` for the sources that burn natural gas or LNG only; the source's `efficiency` (IEA
convention as sample values: gas 0.5, coal 0.38, other fuels 0.4–0.5, nuclear/fusion 0.33, geothermal 0.1, solar/wind/electricity import 1;
`DEFAULT_EFFICIENCY` is the fallback); a non-positive efficiency gives no primary energy or gas, in both engines. The supply chart converts each source (in BCM only gas sources are stacked); its footer note explains the mode (BCM: gas
burnt for power; tCO₂eq: lifecycle emissions) since the title itself ("אספקה לפי:", see **View selector** below) no longer names the unit. In BCM and
tCO₂eq modes the **demand chart shows שעט"ן**. **שעט"ן is final energy in both charts** (TWh × 0.086:
`useDemandChart`, and `SUPPLY_VALUE.toe` / `ratioOf('toe')` in `unitSeries.ts`), so the supply chart's demand line equals
the demand chart's net line and never moves with the supply mix; plant losses are not counted
(`primaryPerJ` of `fuelRatios` is computed but no chart reads it). BCM / tCO₂eq use `fuelRatios` (the mix).
**Total-energy unit menu** (`uiStore.energyUnit`: `mtoe` default / `pj` / `twh`, persisted, shared by every tab): every
**total-energy** chart (the plan charts in `toe` mode, the demand chart also in BCM / tCO₂eq mode, and the
optimisation tab's final-energy chart) shows `EnergyUnitSelect` (`components/charts/`) in place of its Y-axis name:
`StackedAreaChart`'s `unitMenu` prop places it over the axis-name spot and draws the ECharts axis name transparent;
`useChartPng(…, showAxisName)` makes the name visible just for the PNG. The `toe` mode's factor and label come from
`energyFactor` / `energyUnitInfo` in `unitSeries.ts` (an optional `energyUnit` argument on `unitInfo`, `ratioOf`,
`supplyValue`, `fuelValue`, `useUnitFactor`, `energyDisplayFactor`), and the top bar's energy button shows the unit's short
name. **Electricity charts keep a fixed "TWh"** (the TWh/y mode, the priority tab, the optimisation tab's generation chart).

**Export**: PNG (2×, opaque background), CSV (UTF-8 with BOM, for Excel; text cells starting with `= + - @` get a leading
`'` so Excel won't run them as formulas) and **טבלה**, in that order (left to right — first in the RTL row is rightmost,
so the DOM order is טבלה, CSV, PNG) from each chart card (`ChartCard`): טבלה parses the same CSV text (`io/csvExport.ts:
parseCsv`, handles quoted cells) into a `Table` in a modal (small font, `fz="xs"`), numeric cells shown LTR; no extra data
plumbing per chart. The year column (always first) is bold and frozen — `position: sticky; right: 0` (a physical `right`,
not the logical `insetInlineStart`, because a numeric cell's own `direction: ltr` for left-aligning its digits would
otherwise flip what the logical property means for that cell) — like the header row, which needs its own scroll container
to actually be the one that scrolls horizontally: a plain `overflow: auto` div, not `ScrollArea.Autosize` (its width
doesn't shrink to its parent, so the **Modal** ends up scrolling instead, and sticky position is relative to the wrong
element). Chart tooltips are HTML: names that come from files go
through `escapeHtml`. In `StackedAreaChart` the row of the band (or line, within 5px) under the pointer is
bold: a zrender `mousemove` handler finds it with `pickHovered` (interpolated between years, the reduction band first) and
sets `font-weight` on the tooltip rows (`data-tt-series`) directly, since ECharts doesn't rebuild an axis tooltip while the year
stays the same.

**Tracking** (`model/projects.ts`, `pages/TrackingPage.tsx`): an **energy-sources Gantt**. Every source of the
active supply scenario (all of them, enabled or not, in supply-panel order) is a row group; its tasks (e.g. יבוא LNG:
בחינת אתרים, תכנון סטטוטורי, יציאה למכרז, הקמה) are boxes with the task name inside (truncated to the box, full
text in the tooltip). Tasks are stored as `Project` items (internal name kept; `channel` = source key, `power` optional).
`assignLanes` gives overlapping tasks of a source extra lanes (touching ≠ overlapping; a projected delay occupies
its lane; every source gets at least `MIN_LANES = 2` lanes so its KPI box fits). There is **no add button**; clicking
a box opens `ProjectEditor` to edit or delete that task. Instead of the source name, each row group starts (right side)
with a **KPI box** drawn in the chart canvas (a third `custom` series, id `kpi`, in the `grid.right` gutter, so it is in
the PNG; content top-aligned, name 14px / 12px narrow): colour square + name and status pills (בזמן / בסיכון / מתעכב counts; counts only on narrow screens), below
them the % and a progress bar on one line; left of it a narrow box with the new-GW target rotated 90°. The tooltip
on the box has the task count and the full target line. The reference-year selector (2035 / 2040 / 2050,
`uiStore.trackingYear`, persisted) sits above the KPI column: `GanttChart`'s `corner` prop, an HTML overlay in the
chart's top-right corner (`corner(narrow)` render prop): caption "שנת ייחוס" at the right, buttons at the KPI box's
left edge, 10px above the first box (`grid.top = TOP = 48`); on narrow screens no caption and the buttons span the
target box too. It is not in the PNG. The red "today" line's label sits above the axis years (`distance: 24`). The boxes count only the tasks planned to end by the end of
that year (`tasksDueBy`): `channelProgress` (duration-weighted mean progress), status counts, and the new-GW target
from `channelTargets(…, trackingYear)`. Series are addressed by id (`tasks` / `kpi`) in the tooltip and click handler. `onEvents` must stay a stable object
(echarts-for-react disposes and re-creates the chart when it changes); `onSelect` is read through a ref. The status and
owner filters scope both the task boxes and the KPI boxes. Projects persist version 4 (a version-3 list is kept and gets the sample tasks of sources without any; older state is replaced by the current sample tasks: long-term strategic tasks spread to 2050).
One collection-level `asOf` date drives both the "today" line and the status. Status = explicit `status` if set; else progress vs. expected
(linear in time): within 10 points on-track, within 25 at-risk, else delayed (`ON_TRACK_TOLERANCE`,
`AT_RISK_TOLERANCE`). `projectedEnd` extrapolates the current pace when behind (never before the
planned end; `null` with 0% progress more than 30 days after start). `channelTargets` = supply-scenario
capacity at the target year minus at the base year, via `sourceCapacity`, so a retired source has no target.
The Gantt is two ECharts `custom` series: alternating background bands per source group, then the task boxes
(source-colour fill, status-colour outline, thin striped progress strip, dashed extension to the projected end,
clipped at 2 years past the last planned end so the axis isn't stretched) and the `asOf` line.

**Trilemma** (`pages/TrilemmaPage.tsx`, tab "טרילמה"): one card per source of the active supply scenario
(all 14, supply-panel order; 2 columns on phones up to 5 on wide screens). Each card draws the energy trilemma on three
axes (security up, affordability bottom-left, sustainability bottom-right; scores 0..10, the outer triangle is 10)
and the score triangle, the weighted score (`trilemmaMean`, ⅓ each, KPI-size number, no label, always near-black gray) at the top left,
and shows "יישימות: N%" below with a thin bar. A 2D / 3D toggle at the left end of the tab's title row (`uiStore.trilemmaView`, persisted)
switches the same tab between these cards and the feasibility pyramids below. Scores and feasibility are sample
values in `data/trilemma.ts`, editable in the priority tab (stored in `priorityStore`, not in files). Colours: hues evenly spaced by card index (`trilemmaHue`);
`feasibilityColor` lowers saturation (72% → 0) and raises lightness (48% → 80%) as feasibility falls, so low-feasibility
channels fade towards light gray. **Feasibility pyramid** (the trilemma tab in 3D, `PyramidCard`; it was a separate tab, and the old
`/pyramid` link now sets 3D and redirects to `/trilemma`): the same cards,
but each draws a 3D pyramid (`model/pyramid.ts`, orthographic view, by default rotated 20° about the vertical and tilted
atan ½ ≈ 27° above the horizon, so depth is ×sin and height ×cos): the base is the score triangle on the floor with the trilemma grid, the apex sits above the base centroid at
`H_MAX × feasibility`. A height axis rises from the centroid to 100% with ticks every 25% (dashed white inside the
pyramid, solid above the apex). Feasibility is encoded **only by height**: faces are solid in the card's hue, only
their lightness varies with the face normal, back faces are culled. **Drag to rotate and tilt:** in any card a horizontal drag
(pointer capture, ~0.8°/px) or ← / → (10°) turns the scene about the feasibility axis; a vertical drag or ↓ / ↑ tilts it
(`pitch`, clamped 0..80°): down brings the axis top toward the viewer (towards a top view), up towards a side view. Only these
two rotations, no free 3-axis roll. Double-click or Home resets to `DEFAULT_VIEW`. The SVG has `touch-action: none`, so on
phones the page scrolls only outside the pyramids. The view `{ yaw, pitch }` is one `useState` in `TrilemmaPage` (not
persisted) passed to every `PyramidCard`, so all cards move together. The pivot's height in the card (`pivotY`) centres the
axis, floor and labels for the current pitch, using the yaw-invariant reach from the centroid to the floor's outer vertices,
so nothing jumps while turning. Tick labels below 100% hide when ticks are closer than 8px; overlapping axis labels stack
(`placeLabels`). The pivot is the base centroid, drawn at the card centre, and
the floor grid and axis labels turn with it (labels pushed radially outward, anchor flipped near the card edges). The light
is fixed in camera space, so the face toward the viewer stays lit. Mouse-down doesn't focus the SVG (no focus ring after a drag). The card title and the weighted score are in the pyramid's colour (`hsl(hue 62% 46%)`), unlike the trilemma tab's gray score. The units control is hidden on this tab (and on tracking, which also has no scenario-name box in the top bar:
only ⚙); the ⚙ modal acts as on the plan tab.

**Non-electric demand** (`SectorDemand.nonElectric`, optional: `{ fuels, gas (J), growthRate, electrifyOffset? }`, sample
values in every demand preset): final-energy fuels and direct gas per sector; transport fuels shrink by `electrifyOffset` (2.5)
TWh per TWh of added transport electricity, floored at 0; the scenario's efficiency/saving apply too. `upgradeDemand` fills a
missing `nonElectric` from the preset and renames the legacy label "תחבורה (חשמול)" to "תחבורה". In the plan tab, when the
demand chart shows שעט"ן (toe / BCM / tCO₂eq modes), **every** sector's fuels and direct gas go in (fuel Mtoe = TWh × 0.086,
`FuelScope = 'all'`), combined with its electricity into one stacked layer; transport alone still splits into "תחבורה חשמל" +
"תחבורה דלקים" since it's the one sector shown broken out. The supply chart (toe / CO₂) adds the same combined non-electric
demand to the יבוא דלקים נקיים / מימן / פוסיליים bands (shown even when disabled for power), split by the fuel-mix
params; its demand line includes them. The demand parameter panel gives every sector with non-electric demand a second
slider, right below its electricity growth slider, for its own `nonElectric.growthRate` (no side note, unlike the electricity
slider's vs.-base delta). `FuelScope` is `'none'` (TWh/GW, the "חשמל" unit group: electricity only) or `'all'` (toe mode
only); `DemandColumn` is shared as-is by both tabs (no prop), so this panel is identical there too.

**Supply modes and build-out rules** (the plan tab; the old "תכנון תרחישים" tab and `ScenarioPlanPage` are gone, `/scenarios`
now opens the plan tab in the limited mode): the supply chart card has a **היצע: חופשי / מוגבל לביקוש** switch
(`ModeToggle`, `uiStore.supplyLimit`, persisted; a display setting, it writes nothing to the scenario). **חופשי** (`SupplyChartFree`):
each source delivers what its curve gives, the gap stays white; below the parameter panel, the coverage panel
(`CoveragePanel`: energy and peak coverage at the target year and the horizon, the gap, the years that fall short) and the
auto-adjust panel. **מוגבל** (`SupplyChartLimited`): each carrier is cut at its demand (`planSupply`: stacking order rule channels, then the
other enabled sources, gas last; an electricity surplus over the demand is cut from **every source in proportion**, energy and firm power each by their own factor), the gas is **computed on the fly** by `fillGas` within the gas
source's `maxBuildRate` (`useLimitedSupply`, module-level memo; not stored), dashed bound lines mark electricity demand and
electricity + fuels in the toe, bcm and co2 modes, in the free mode too (`demandBounds`; the solid total line is tagged "+ גז = כולל", the bounds "חשמל" / "+ דלקים"; in TWh/y, GW and GWeff only the electricity line, tagged "חשמל": TWh/y is the electricity unit group, and fuels have no installed power), a thin warning (`ShortfallAlert`) lists the
years the build rate leaves uncovered, and a button writes the computed gas curve to the scenario (`applyAutoFill`, undoable).
`useModeSupply()` gives the chart, the KPI cards and the panels the stored (free) or the limited supply. Both modes share the view
selector, the policy menu, units, detail level, expand state and the shared Y scale. On an unedited preset both modes have the same
gas curve (tested). A gas source with a capacity factor or credit of 0 is not divided by a tiny floor (that gave millions of GW): the term it cannot serve (an energy gap at CF 0, a peak gap at credit 0) is left out of its need and the year is reported as a shortfall (`power` = that gap per year-second / as is, a lower bound), also without a `maxBuildRate`; both engines do the same. **KPI cards:** net demand, peak demand, max gas power capacity (`model/kpis.ts` `gasFleet`: installed GW of the
gas-burning sources at the target year and the horizon, the hint has the peak and its year), cumulative gas use in BCM
(`cumulativeGasBcm`: gas burnt for power plus direct gas from the base year through the card year), land use (km², see
**Land use** below) and renewable share.
**Rules** live on the sources (`SupplySource.rule`: `mode` rule / points / residual, `start`, `initial`, `rate`, `rampYears`,
`total`; W or, for the fuel bands `importClean` / `hydrogenImport`, fractions; gas and fossil import are `residual`; `maxBuildRate`
W/yr is a separate source field, a catalogue default copied from `energySystem.maxAnnualBuild`), so they are saved in files and
reset with the slot. Every channel row is one control in `SupplyParams` (carrier sections חשמל / דלקים / גז, categories, channels,
`FuelRows` for the fuel mix): its main slider sets the horizon GW through `supplyStore.setHorizonPower` (a rule channel keeps its
rule's shape and is rescaled by `retargetRule`; any other scales its points from 2030), and its ⋯ panel has the **מסלול** tab
(`RuleEditor`): a כלל / נקודות switch; the rule fields (start year, "הספק בסוף שנת ההתחלה", yearly addition, ramp, total) call
`setRule`, which rewrites the channel's curve (existing fleet + rule, capped by `maxPower`) and refills gas. **Editing a point
detaches the channel from its rule** (`updateSource` with a `capacity` sets `mode: 'points'`; shown as "מותאם", and an auto-adjust
that changes a channel's curve detaches it too); "החל כלל מחדש" (`attachRule`) reattaches it. A detached rule keeps its fields.
`setRule`, `setHorizonPower`, `detachRule` and the fuel-share sliders (`setFuelBand`) are **undoable** (`previous` keeps the
scenario from before the first such edit since the last other edit, so a slider drag is one step; the header's ביטול button and
the auto-adjust panel's Undo use it). The fuel shares are read and written straight on the two fuel sources' rules (`fuelBandOf` / `fuelBandRule`, `setFuelBand`; a
source with no rule has no share, and `upgradeSupply` / the server's `fill_missing_rules` give a scenario the policy's rules explicitly, never at read
time); `ScenarioPlanParams` survives only as the authoring input of the fit (`planPresets.json`, `withPlanParams`) and to read a legacy
`SupplyScenario.planParams` in an old file or persisted state, which `upgradeSupply` converts and drops. See `docs/UNIFIED-SUPPLY-TAB-PLAN.md`
(all three phases done). The solar channels are three PV channels (the old 30% / 40% panels `solar30` / `solar40` are gone; `upgradeSupply` drops them from
old scenarios, and a legacy `planParams` / v1 file reads them as rooftop / agro-PV): ground-based PV (`solar`, "PV קרקעי", formerly "PV שדות"), agro-PV (`solarAgro`, "אגרו-סולאר", panels raised above crops) and rooftop PV (`solarRooftop`, "PV גגות"), in that order, all with sample Gantt tasks (`upgradeSupply` renames a saved source
that still has an earlier default label). The existing thermo-solar fleet (`csp`, Ashalim) is on by default in every policy at a constant 240 MW. Declared defaults: PV fields (base + 1 GW/y), rooftop (from 2030,
0.5 GW/y), agro-PV (from 2035, 0.5 GW/y), electricity import (1 GW in 2030, +1 every 5 years, 4 steps, linear between), deep geothermal (from 2035, slow: 10-year
arc to 0.2 GW/y) and fusion (from 2040, 5-year arc to 0.5 GW/y); gas fills the rest. Fuels: clean fuels (from 2030, to 20% of fuel
demand at the horizon) and hydrogen (from 2040, to 10%), fossil-fuel import fills the rest; direct gas = its demand. Fuel
units (`fuel.ts`: `fuelGasVolume`, `fuelCo2` with combustion factors) have no plant efficiency.

**Land use** (`model/landUse.ts`, `backend/energy_model/landuse.py`, in the goldens): every supply source may carry `landUse` (m² per W of
installed power; the UI shows dunam/MW, ×1000) and `landUseImprovement` (fraction per year); both are catalogue `defaults`, sample values (PV fields
12.5 dunam/MW, agro-PV 20, rooftop 0 = existing roofs, CSP 30, wind 3 (direct footprint), gas / nuclear ~1–2, imports 0). The footprint of
capacity built in year y is `landUse × (1 − landUseImprovement)^(y − baseYear)`, so PV needs less land per W as time goes on
(1.2%/yr for fields and rooftop, 0.8% agro-PV). `computeLandUse` walks each source year by year: the base-year fleet has the base footprint,
every increase in installed power adds `ΔW × footprint(year)`, a decrease (retirement) removes land in proportion; it is not a stored series.
The plan page's land-use KPI card shows the total in km² at the target year and the horizon, with the PV share (sources whose `profile` is
`solar`); the source gear's **פרמטר** tab edits both fields and shows that source's land at the horizon. Agro-PV's land stays farmland, but its
area is counted in full. OSeMOSYS ignores land use (no constraint yet).

**Channel priority** (`model/priority.ts`, `pages/PriorityPage.tsx`, third tab "תעדוף ערוצים", `/priority`): four
weights (sustainability = emission reduction, affordability, security, feasibility; `priorityStore.weights`, normalised to
sum 1) give each channel a merit `Σ w × score` (0..10; feasibility % / 10). Channels are ranked by merit (stable on ties).
`idealSupply` builds the ideal curve: the **existing fleet** (each source's base-year capacity, flat until its own
`retireYear`; a source with no fleet starts disabled), **early retirement** (fleet of a source with merit < `retireBelow`
ramps linearly to 0 by `retireByYear`; 0 = off; it stays in the ranking, so it is rebuilt only if the channels above it
can't cover), then `autoFill` with `fillPriority` = the ranking of channels with feasibility ≥ `minFeasibility`, then
`topUpEveryYear`. **Start years:** channels with a long lead time have a range `{ earliest, realistic }`, read from the
supply source's own `earliestYear` and `realisticYear` (`startRangesOf`; the policy templates: fusion 2040/2045, nuclear
2035/2042, geothermal 2035/2040, LNG 2030/2038, hydrogen 2032/2038, clean fuels and electricity import 2030/2035; a source
with no `earliestYear` has no limit). The same `earliestYear` is the OSeMOSYS model's first build year, so there is one start
year per channel, not one per tab. The effective year slides
linearly from earliest (normalised feasibility weight 0) to realistic (≥ `FEASIBILITY_WEIGHT_FULL = 0.5`); `autoFill`
and `topUpEveryYear` build nothing new in a channel before it (a zero point at `start − 1` keeps the ramp from leaking
earlier); the existing fleet is not affected. Only the priority tab uses them: the plan tab's auto-adjust and the presets
don't. Editable in the table (earliest / realistic, effective year below; clearing earliest removes the limit); an edit
writes the active scenario's source (`supplyStore.updateSource`), so the plan tab's ⚙ gear and the optimisation tab see it.
**Caps** are the source's `maxPower` too (`capsOf`: the scenario's own cap, else the sample potential in `defaultMaxPower`,
null = none); clearing a cap in the table returns to the sample potential. Without caps the top channel takes everything. Years still short are returned as `shortfall`
(red alert). The page shows the weights, the options, KPIs (emissions, mix merit, mix feasibility, renewable share) vs.
the active scenario, the ideal chart (active supply total as the dashed compare line) and the ranking table. Scores and
feasibility are editable there (persisted in `priorityStore`, Zod-validated; also used by the trilemma and
pyramid tabs through `useScoreOf`; "אפס ציונים" restores the samples); caps and start years are edited on the scenario's sources. "החל על תרחיש ההיצע הפעיל" writes the
ideal scenario to the active supply slot through `applyAutoFill`, so Undo works. Scores are not saved in scenario files yet.

**Python backend** (`backend/`): the reference engine for the server, batch runs and notebooks. The engine works on
plain dicts in the JSON shape (camelCase); request bodies are validated with the Pydantic models in `schema.py`.
**Parity:** `src/test-support/goldens.ts` (not in `model/`: it reads the data files) computes, for every demand × policy preset, `computeSeries`, sub-sectors, non-electric
demand, `planSupply`, `fuelRatios`, `autoAdjust` (as is, and on supply ×0.6 / ×1.5), `idealSupply` and `mixMetrics`;
`npm run goldens` writes them, `goldens.test.ts` fails when they are stale (numbers compared within a relative 1e-12, because another Node / V8 version or platform gives different last digits), and `test_goldens.py` requires the Python
engine to match within 1e-9. `zod-schema.json` (Zod 4's `z.toJSONSchema`, `src/schema/export.ts`) is compared field by field with the Pydantic models.
Plan presets live in `src/data/planPresets.json` and the preset names + the saved-at stamp of the fitted files in `src/data/presetNames.json` (also read by `he.ts`), so both engines read them; `PLAN_BASE_YEAR` / `PLAN_HORIZON_YEAR` (2025 / 2050, in `data/scenarioPlan.ts` and `data.py`) are the planning window the rules were authored for. JS rounding is kept (`js_round`, `round_up2`).
API: `/api/health`; compute (`/api/series`, `plan-supply`, `auto-adjust`, `apply-plan-rules`, `ideal-supply`);
`/api/scenarios` (CRUD of `energy-dashboard/v2` envelopes; a v1 upload is converted by `migrate.py` and stored as v2); `/api/osemosys/model`, `/api/osemosys/runs` (submit, list,
status with queue position and log tail, `GET …/runs/{id}/log?offset=N` (the log from a byte offset, ANSI codes stripped:
the page follows it live), `GET …/runs/{id}/parameters`, result, `POST …/runs/{id}/cancel`, `PATCH …/runs/{id}` `{name}`
(rename; empty removes it), `DELETE …/runs/{id}` (deletes a finished run's json / result / log / params; 409 while queued or
running), `GET …/runs?limit=` (default 20, max 500)). Each run saves `runs/<id>.params.json` at submit
(`osemosys/params.py`: system, useful demand per year, every technology's costs / life / CF / limits, fuel prices, in the model's
units PJ / GW / $/kW / $/GJ); an older run without one gets it computed from its stored request. State = atomic JSON files under `STATE_DIR` (not SQLite: the
mirror uploads files while the app runs), mirrored to a Google Cloud Storage bucket (`STATE_BUCKET`, no token: the
service authenticates as its own Cloud Run service account): restored on start,
pushed every `SYNC_EVERY` s when changed, right after a run and on shutdown. `HubSync.flush` holds no lock that `mark_dirty` / `mark_deleted` take while it talks to the bucket (a separate lock only serialises flushers; names marked meanwhile wait for the next push), and the runner's lock covers only its queue bookkeeping: joining the child, storing the result and `on_finish` run after it is released. Deleted files (runs, scenarios) are queued with
`HubSync.mark_deleted` and deleted from the bucket on the next push (`HubClient.delete`), so a restore doesn't bring them back. Runs are child processes (spawn), at most
`MAX_ACTIVE_RUNS`, with `RUN_TIME_LIMIT`; runs cut off by a restart are marked failed on start. A failed run's `error` is one short line (`store.short_error`: first line, at most 200 characters); the traceback goes only to the run's log, and `read_log` / `log_tail` replace the server's absolute paths (app, Python, home, temp, state folder) with markers like `<app>` (`store.redact_paths`; offsets still follow the raw bytes). `RUN_TOKEN` (header
`X-Run-Token`) guards writes; reads stay open. On Cloud Run (`K_SERVICE`) or with `RUN_IN_REQUEST` an empty or blank token stops the server at start (fail closed). Every year in a request is bounded (2000..2100) and the lists have maximum lengths, so one request cannot pin the instance. **State growth is bounded:** at most `MAX_QUEUED_RUNS` (20) runs wait in the queue (one more is 429 "queue is full", before any file is written); after each finished run `Store.prune_runs` keeps the newest `RUN_KEEP` (200) finished runs and deletes the rest here and in the bucket, except runs that have a name and are younger than 30 days (queued / running runs are never touched); `list_runs` keeps an in-memory summary cache keyed by file mtime and size, so polling does not re-parse every run file; `log_tail` reads only the last 64 KB; a request whose `Content-Length` exceeds `MAX_BODY_BYTES` (5 MB) gets 413 (chunked uploads are not covered); out-of-range settings stop the server at start. Writes are atomic (temp file, fsync, rename, the temp removed on failure, `allow_nan=False`). The bucket mirror restores and pushes only `scenarios/<id>.json` and `runs/<id>` + `.json` / `.result.json` / `.params.json` / `.log` (`store.mirrored_name`: a safe id and a known suffix, so a stray blob can't write outside the state folder), and pushes only files whose (mtime, size) changed since the last push. `PUT /api/scenarios/{id}` is serialised per id and honours `If-Match` with the `ETag` that `GET` returns (412 on a stale one). On Cloud Run `/docs` and `/openapi.json` are off; a malformed or out-of-range setting stops the server at start naming the variable (`Settings.from_env`); `/api/health` has `stateRestore` (`off` / `ok` / `failed`). The request bodies (`schema.Strict`) reject unknown fields, NaN and Infinity; a `growthRate` is bounded to (-1, 1]; an arithmetic overflow is a 422; the 422 body leaves out the echoed input. A run's `warnings` list the demand sectors and supply sources the catalogue does not know (the model builder drops them). A child that ignores `terminate()` is killed after `TERMINATE_GRACE` and joined (`runner.stop_process`; cancel does it outside the lock, removes the child's `.result.tmp.json`, and hands pruning / `on_finish` to the loop thread); `Runner.stop` also fails the queued runs; `submit` saves the run's parameters before it is queued (a request that cannot become a model is 422); with `RUN_IN_REQUEST` at most `MAX_WAITING_REQUESTS` (8) submits wait for their run, the rest answer at once as queued; `read_log` decodes with an incremental decoder (a cut character waits for the next read, invalid bytes become U+FFFD, the offset counts bytes); `GET /api/osemosys/model` is built once per process; `HubSync.stop` logs its duration. A state file that cannot be parsed is renamed `<name>.corrupt` (never listed or uploaded) and the runner loop survives a failing run: that run is marked failed and the queue goes on. Settings are env vars (`api/deps.py`). `RUN_IN_REQUEST=1` (set on Cloud
Run, which throttles the CPU between requests) makes `POST /api/osemosys/runs` wait until its run ends and return it
finished; the run is still a child process, so status, log and cancel work, and `OptimizePage` shows the active run from
the run list while the request is open. The client's health check waits up to 25 s with one retry (cold start).

**OSeMOSYS** (`backend/energy_model/osemosys/`): **one dataset.** The model is generated from the dashboard's files only
(no vendored model, no overlay): `build.py` takes the demand and supply scenarios, `catalog.json` and `energySystem.json`.
Years = the demand scenario's base year to its horizon; 6 timeslices (`energySystem.timeslices`, the year split). **Demand:**
each sector / sub-sector is a demand commodity in *useful* energy: its net electricity, fuels and gas (after efficiency /
saving; transport fuels and gas split by `fuelShare`) × the end-use efficiency of its `kind` (`energySystem.endUse`:
transport fuels 0.4 = the dashboard's `electrifyOffset`, heat-pump vs boiler for heat/cooling…), with a demand profile per
kind. End-use technologies `USE_<commodity>_<ELEC|FUEL|GAS>` (a sector's own `endUse` in the demand scenario overrides the kind's efficiency / cost / life / CF field by field: `build.end_use_spec`; the gear shows the kind's value as the placeholder): in kind `fixed` each carrier's activity is held at the
dashboard's value (no switching); in `heatCool` / `industrialHeat` / `transport` the model picks the mix, from a base-year
fleet (sized by the carrier's base use / capacityFactor) that retires linearly over its operating life, with capex /
fixed cost per W of useful output. **Supply:** each source is one technology (`PWR_<key>`, `H2_<key>` for green / blue
hydrogen, `STO_<key>` for storage, which only adds firm capacity) with its own economics: `capitalCost`, `fixedCost`,
`variableCost`, `operatingLife`, `efficiency` + `inputFuel` (input ratio 1/efficiency), `emissionFactor`, `profile`
(timeslice capacity factors keeping the source's yearly CF; no profile = dispatchable up to
`dispatchableAvailability`), `earliestYear`; the reserve-margin tag is its `capacityCredit`. The base-year fleet is
`residual_capacity` until `retireYear`; no new build in the base year (it is the existing fleet) nor before `earliestYear`,
and at most the source's `maxBuildRate` W per year after it (the catalogue default, copied from `energySystem.maxAnnualBuild`: sample values; solar 1.2 GW/yr, gas 1.5; `maxAnnualBuild` stays the fallback for a source without one;
`follow` always allows the dashboard curve's own yearly rise). **History lock:** years up to `energySystem.historyUntil`
(2026) are held at the dashboard: every enabled source's capacity = its curve and every switching end-use technology's
activity = the scenario's carrier split; the planning reserve is 0 through them and then ramps from 1 to `reserveMargin`
over `reserveMarginRampYears` (5), since build is capped. Switching end-use fleets add at most `maxAnnualSwitch` (per kind)
× the fleet their peak useful demand needs per year (≈ stock turnover), so the mix can't flip within a year, and each
runs at most its `capacityFactor` over a year (OSeMOSYS `availability_factor`; full capacity within a timeslice, for the
peak), so an existing fleet sized for the peak (gas boilers at 0.3) can't triple its yearly use and take another carrier's
share without new build;
disabled sources can't be built; `capped` adds `maxPower` as `capacity_gross_max`, and electricity import (`LIMITED_IN_EVERY_MODE`) is capped by its `maxPower`, else the catalogue's `potentialGW`, in every mode; its yearly output may rise by at most one year's maximum build at its availability (`limit_output_ramp` in `build.py`: a linopy constraint added through tz-osemosys's private `_m` / `_linear_expressions`, so the exported osemosys_israel YAML does not carry it (the export README says so, and the export-parity test compares with the ramp-free `Model(**build_model_dict(...))`; the ramp binds only when idle import capacity becomes attractive at once, e.g. a carbon price that jumps in 2035, and a test shows the objective then differs)); `follow` puts the dashboard curve in
`capacity_gross_min` (the base year stays the fleet; a curve that rises before `earliestYear` moves that limit back). **Fuels:** `IMP_<commodity>` imports priced per J (some from an
earliest year); the end-use `Fuels` carrier comes from `BLD_OilProducts` / `BLD_CleanFuel` / `BLD_Hydrogen` with combustion
emissions (equal to `FINAL_EMISSION_FACTOR` in `fuel.ts`; tested). A fuel import may carry `activityAnnualMax` (J/y): free
`Waste` is capped at ~60 PJ/y. A source whose `inputFuel` is `Electricity` (green hydrogen) gets no emission ratio in the
model (its electricity is counted at generation). System: discount rate, reserve margin (firm capacity ≥ highest timeslice
electricity production × factor; 1.45 = the ~1.25 peak-to-timeslice ratio × a 15% reserve, since the slices are averages),
carbon price. **Run overrides:** `RunRequest.system` (`SystemOverrides`: Zod `SystemOverridesSchema`, Pydantic `schema.SystemOverrides`: `discountRate` 0..0.3, `reserveMargin` 1..3,
`carbonPrice` = sorted points `{year, price $/kg}` (0 before the first, linear, flat after the last), `fuelPrices` by imported commodity (base year, $/J) and `fuelPricesEnd` (horizon year: the price then changes linearly, one `opex_variable` value per model year; `effective_system(overrides, base_year, horizon_year)` returns it as `fuelPaths`, which the LCOE averages over the plant's life); **natural-gas limits** `gasAnnualMax` (m³/y) and `gasTotalMax` (m³ over the whole model period, from the base year: a finite reserve), both optional, no sample value = no limit: `build._fuels` writes them on the `IMP_NaturalGas` technology only (LNG is a separate, unlimited import) as `activity_annual_max` (the lower of it and the file's own `activityAnnualMax`) and tz-osemosys's `activity_total_max` (OSeMOSYS `TotalTechnologyModelPeriodActivityUpperLimit`; a fuel import in `energySystem.json` may also carry `activityTotalMax`, J); the limit counts the gas for power and the direct gas of the end-use technologies, and the base year counts against the total; `parameters()` saves them in BCM; a bad request or an unknown fuel is a 422). **Emissions target and carbon removal:** `emissionTarget` (fraction 0..1: the net CO₂ of the horizon year as a share of the base year's; the UI shows %, empty = none) and `cdrPrice` (a path like the carbon price, $/kg removed; sample `energySystem.json` `cdr.price` = 0.1 = $100/t; held at its first price before its first point, `build.cdr_price_at`). With a target the model gets a `CDR` technology (`build._cdr`: no capacity cost, no limit, `opex_variable` = the year's price per tonne; its activity is recorded as the emission of a second impact `CDR`, since tz-osemosys gives a technology with no input or output no activity; the carbon penalty is on the `CO2` impact only, so removal is never paid out by a carbon price, which would make it an unlimited profit above its cost). `solve.run` solves **twice**: once without the target to read the base-year CO₂ (a cap relative to the model's own base-year variable would let the optimiser inflate the base year), then `build.add_emission_target` adds `CO2[y] − CDR[y] ≤ path[y]` (`EMTARGET_<y>`, linopy constraints like the output ramp: not in the exported YAML) for the years after `historyUntil`, on a straight line from the base-year level to `target ×` it at the horizon (`build.target_path`), and the model is solved again (`Model._build()` is cached, so the second solve is cheap). The result's `emissions` are **net** (gross − removal) and `emissionsBySource` has a negative `cdr` band; `emissionTarget: {target, baseCo2, path, impliedPrice}` carries the cap per year and the **implied carbon price** per year = `−dual × (1+r)^(y−base+0.5)` of that year's cap (the solver's mid-year discount factor undone; $/kg): the marginal cost of the target, which is the price that makes the model meet it on its own, never above the removal price (removal is unlimited) and 0 where the cap does not bind. Because the cap always has the removal to fall back on, a target never makes a run infeasible (without removal a hard cap was infeasible below ~25% of the base year: fixed-kind demand cannot switch carriers). A priced run at the implied path meets the target or beats it (the early, high prices build capacity that stays)
is merged over `energySystem.json` by `build.effective_system(overrides, base_year)`, the one function behind the model, `params.py` and `export.py`; it is stored in the run's
request (only when non-empty) so a rerun and the parameters endpoint see it. The carbon price is **per year**: `build.carbon_penalty` writes `impacts[CO2].penalty = {region: {year: M$/Mt}}`
(= $/t; a flat path gives the old scalar's numbers every year; zero throughout = no penalty, as before). The penalty is charged on every emission, including fuels burnt in final use.
**Cost reporting:** `TotalDiscountedCost` includes the penalty and tz-osemosys exposes no penalty variable, so `solve.py` rebuilds the discounted **carbon charge** (emissions × the year's
penalty ÷ `(1+r)^(y−base+0.5)`, the solver's own mid-year factor) and reports `objective` and the per-year `discountedCost` **without** it, plus `carbonCharge` (objective + carbonCharge =
the solver's total; tested). `params.py` saves the effective values: `system.carbonPrice` = a $/t value per model year (an older run has the single `emissionPenalty`).
`test_osemosys.py` checks the sample economics stay within public ranges (ATB / IRENA / Lazard / IPCC). **Units at the solver boundary only:** the LP gets PJ,
GW and $M (`capacity_activity_unit_ratio` = 31.536 on every technology; capex ×1e3, variable ×1e9, emissions kg/J ×1e6 →
Mt/PJ); `solve.py` converts back: capacity W, electricity / hydrogen / fuel-import J per source, the end-use mix (J per
commodity and carrier), CO₂ kg, discounted cost $. `export.py` writes the generated model in osemosys_israel's layout; the
exported YAML loads with `Model.from_yaml` and solves to the same objective (test). Every preset pair solves in all three
modes (test).
The **optimisation tab** (`OptimizePage`): the demand preset and supply policy menus (`ScenarioSelect`, the same stores and
selection as the plan tabs' chart cards, so a choice on either tab shows on the other), an optional run name (`RunRequest.name`, trimmed to 80 characters by the server and saved with the run; no run-token field on this tab: the token is entered once in the ⚙ modal's "שמירה בשרת" card, and a 401 on a run points there), run mode (free / capped / follow), run, poll every 3 s (queue position, running time), cancel, history;
above the run controls, the **הנחות המודל** panel (a source-icon grid that turns sources on / off, and the technology table with LCOE; see `components/optimize/` and
`docs/OPTIMISE-ASSUMPTIONS-PLAN.md`, phases 1 and 2: the "מערכת ומחירים" box (carbon price path, **"יעד פליטות"** (% of the base year's net CO₂ in the horizon year, empty = none) and **"הסרת פחמן (CDR)"** (the removal price path, default flat $100/t, edited with the same `CarbonPriceEditor`, which takes `value` / `onChange` / `variant` "carbon" | "cdr" and has no "none" shape for removal; `carbonShape.cdrPriceAt`), discount rate, reserve factor, fuel prices, and the "משאב הגז הטבעי" panel: a yearly cap in BCM/y and a total in BCM from the base year, empty = no limit; `modelStore`) is sent with
the run as `system`, saved with it ("פרמטרי ההרצה" has a per-year carbon-price table), and the LCOE column and the gear header follow it; with a carbon price the cost KPI is
labelled "בלי מחיר הפחמן" (the carbon charge has no card of its own); phase 3 (the "not chosen" list, run-list label suffix) is not built); the source gear on the plan
tab has a header line with the source's LCOE, running cost, capacity credit and status chips;
under the status two `Disclosure` sections (rotating-triangle handles): **פלט הפותר** (`RunLog`: opened when a run is submitted and kept open while it is active or if it failed, collapsed when it ends successfully (`OptimizePage.logOpen`, set in `show`); reads
only the new log bytes every second, a `\r`-rewritten progress line shows its last state, auto-scrolls unless scrolled up; the child
process is line-buffered and `solve.run` prints stage lines, since building the model is otherwise silent) and **פרמטרי ההרצה**
(`RunParametersPanel`: loaded when opened; system / demand / technologies (filtered by group; electricity import is in the "יבוא" group with the fuel imports, `IMPORT_SOURCES` in `params.py`) / fuels tables, CSV); four charts in
a 2×2 grid, top right to bottom left: **final energy by carrier** (the model's end-use choice, in the total-energy unit with
its axis menu; compare line: the dashboard's final energy; the model's total sits below it when it electrifies more, since electricity
needs 2.5–3× less final energy for the same useful energy; the footer says so), **electricity generation** by source (TWh; compare lines: the scenario's net electricity demand in blue and its uncurtailed
generation `computeSupply` in gray, since the model makes the electricity its own end-use mix needs), **installed capacity**
(GW) and **CO₂ emissions** by source (`RunResult.emissionsBySource` from `solve.py`; the supply categories expand into their
sources like the other charts, and the fuels burnt in final use are one expandable group `cat:_finalUse` whose items are the
server's `_finalUse:OilProducts / CleanFuel / Hydrogen / gas` keys (`final_use_key`); a run from before the split has a plain
`_finalUse` band, and older ones draw their total; compare line: the active scenario's emissions from `usePlanSupply`, as the
scenario-planning tab counts them; a run with an emissions target also draws the cap as a second dashed line, the carbon removal as a negative `cdr` band (`CDR_COLOR`; group `cat:cdr`) and, under the chart, `ImpliedPrice`: the carbon price that achieves the target, large for the horizon year and every 5th year after it, "the target needs no price" when it is 0); six KPIs (`pages/optimize/runKpis.ts`, all in one row on a wide screen, wrapping on narrow ones; a second row below holds the natural gas the run uses in BCM, cumulative from the base year, `cumulativeGasBcm`: the gas and LNG imports, so power, direct use and blue hydrogen): the discounted cost of the single year and the cumulative discounted cost (`cumulativeCost`: from the base year through the target year and through the horizon, the latter being the objective), CO₂ and
renewable share, then the clean-fuel share (clean-fuel + hydrogen imports out of those plus the fossil import) and the imported share (LNG, coal, fossil and clean fuels,
hydrogen and electricity imports out of all fuel imports plus the electricity of sources that burn no fuel), all at the target year and the horizon. **ניהול הרצות** (`RunsManager`, a modal next to the history
menu; a left-aligned row "ייצוא" + CSV / Excel icon buttons, then "ייבוא" + CSV / Excel icon buttons): rename runs (the names are staged and written by **שמירה**, **ביטול** discards them; the history menu shows the name first), tick rows and delete them with one trash can in the footer row below the divider (opposite Cancel / Save) (the rows are only hidden: **שמירה** asks, then deletes them on the server; **ביטול** restores them; active runs can't be ticked); the list (id, name, date, mode, status, seconds) exports as CSV or Excel (`io/runsTable.ts`, `io/xlsx.ts`; embedded: CSV text), and **טעינת CSV / ייבוא Excel** read names back by the id column and stage them like typed names (runs themselves can't be created from a file); if the run on display is deleted the newest one is shown. The ⚙ modal gets a **שמירה בשרת** card (save / pick / open /
delete, token field) and auto-adjust runs on the server when it is up (else in the browser: same result).

## Conventions

- **PRs:** when the user asks to open a PR and/or merge it into `main`, just do it: no plan-approval step or
  confirmation is needed for creating a PR or merging it into `main`. Never write a plan or ask "should I proceed?"
  for this; even in plan mode, exit it at once with a one-line plan and go straight to creating / merging the PR
  (still wait for green CI before merging).
- **Two engines, one result.** A change to a calculation in `src/model/` is made in `backend/energy_model/` too, then
  `npm run goldens` and `npm run test:py`. A schema change: Zod, `npm run schema`, then `schema.py`. Python code: ruff
  (line length 120), English docstrings like the TS code (see **Code comments are in English** below).
- **SI everywhere.** Stored data, schemas and both engines use J, W, kg, m³, $ and fractions; convert only for display
  (`model/units.ts` / `energy_model/units.py`). Sliders keep display-unit ranges and write SI. A new economic or physical
  field goes in SI with its unit in the Zod `.describe` / JSDoc. OSeMOSYS data lives in `src/data` (scenarios +
  `energySystem.json`), never in the backend.
- **Calculations live in `src/model/` as pure functions** with tests next to them. Anything that
  touches React or a store goes in `src/store/` or a component, never in `model/`.
- **`noUncheckedIndexedAccess` is on** (`tsconfig.json`): `arr[i]` and `record[key]` are `T | undefined`. Use `!` only where the index is known to be in range (a loop bound, a key from the same list); where it can really be missing, give a default (`?? 0`) or a guard.
- **Types come from Zod.** Add or change a field in `src/schema/index.ts`; don't hand-write a
  parallel interface. If the saved-file shape changes incompatibly, bump `SCHEMA_VERSION` and add
  a migration in `src/io/scenarioFiles.ts`.
- **All UI strings go in `src/i18n/he.ts`.** The UI is Hebrew and RTL (`<html dir="rtl">` +
  Mantine `DirectionProvider`). Numbers and units that must read LTR get `direction: 'ltr'`.
- Mantine `Slider` accessible names go through `thumbLabel`, not `aria-label`.
- **Sliders:** one style for all, in `Slider.module.css`, applied through the theme in `main.tsx`;
  don't style sliders locally. Parameter sliders use `CenteredSlider`: the range comes from
  `centeredRange` so the **active preset's value (from `src/data/scenarios/*.json`) is in the middle**, and the
  result (TWh in the horizon year) shows at the side. Sector rows control growth %, source rows the
  installed GW in the horizon year (`scaleCapacityFrom`: every anchor from 2030 to the horizon scales by the same
  factor, so 2030 and 2050 move proportionally; earlier points stay; a 2030 point is added if missing). Reduction sliders (`centered={false}`) start at 0.
  Detailed parameters (anchor years, CF, credit, curve, LF…) are hidden behind the ⋯ three-dots button, in a tabbed panel.
- In RTL, the left arrow key increases a slider value (min is on the right).
- Zustand selectors must return stable values (state fields or store actions). A selector that
  builds a new function or object each call causes an infinite render loop (React error #185).
- `localStorage` access goes through `src/store/safeStorage.ts`, so a failure never breaks the app. Store writes are debounced per key (`debouncedWriter.ts`, 200 ms trailing; `getItem` sees a pending value) and flushed on `visibilitychange` (hidden) and `pagehide`, so a slider drag writes once, not on every tick (about 300 KB of JSON each); `safeSetItem` (the `/backup` copy) writes at once. A failed write (full quota, blocked storage) calls the handler registered with `onStorageFailure` once (`main.tsx` shows one notification that changes are no longer kept).
  Persisted state is re-validated with Zod on load and **repaired, not replaced**: a source / sector / field / task that fails the schema takes its value from the baseline (`store/persistRecovery.ts`), a copy of the saved blob is kept under `<key>/backup`, and one notification says so. Edits that would not load again (an operating life below 1, an efficiency of 0) are clamped by `sanitizeSourcePatch` and the gear's limits (`ECONOMICS_LIMITS`).
- **Opening a file over edited data asks first** (`io/slots.ts`, `io/editState.ts`, `io/replaceConfirm.ts`, `layout/ReplaceConfirm.tsx`): a slot (a demand / supply preset slot, or the projects list) counts as edited when it differs from what it was last loaded from or saved to a file, else from its preset; then open, drop and open-from-server show a Mantine confirm. Reset forgets the saved state. A file-picker that fires neither `change` nor `cancel` is settled by `settleOnFocus`.
- **Files and the token:** a file over 25 MB (`io/fileLimits.ts`) is refused before it is read (scenario, workbook, runs list); `safeFileStem` strips control characters, trailing dots and spaces, cuts to 100 and prefixes Windows device names; an imported workbook is named after its file (cut to 100) and passes `DemandScenarioSchema` (`finishImport`) before it reaches the store; the run token is sent only on writes (`requestHeaders`), `VITE_API_URL` must be HTTPS unless it is localhost (`checkApiBase`: otherwise the app runs without a server), the token field has `autoComplete="off"`; tooltip HTML escapes every text from a file, and an on-screen CSV table shows cells without the formula-protection apostrophe (`unprotectCell`; the CSV file keeps it).
- **Dates are real days:** `isoDate` in the schema (and `IsoDate` in `schema.py`) refuses `2025-13-45` (a regex alone passed it); `parseDate` gives NaN for such a string instead of rolling over.
- File handles (Chrome/Edge "Save" to the same file) are kept in memory in `scenarioFiles.ts`,
  never persisted.
- **The app must also work embedded in a sandboxed iframe** (the claude.ai Artifact). There,
  downloads, `showSaveFilePicker`/`showOpenFilePicker` and `window.confirm()` don't work. So:
  `isEmbedded` in `scenarioFiles.ts` switches Save and CSV export to a dialog that shows the text
  for copying, PNG export to a dialog showing the image, and Open to a plain `<input type="file">`; confirmations are Mantine modals, never `confirm()`.
  `main.tsx` sets `dir`/`lang` on `<html>` from code and honours a host `data-theme` attribute.
- **KPI cards** (`KpiCard`, `PlanPage`): each card shows the target year and the horizon year side by side
  (2035 and 2050 by default; one column if they coincide). `fmtPct` keeps one decimal when a value below 100%
  would round to 100%. Number + unit inside Hebrew hint text is wrapped in LTR isolates (U+2066…U+2069).
- **Detail level** (`uiStore.detail`, default `medium`, persisted; control titled "פירוט" next to TWh/GW, plan tab, showing
  three dots — large / medium / small — with hidden text names and tooltips): `high` shows
  everything; `medium` hides the side values (TWh/GW, vs-base note) and the panel hints, leaving clean sliders
  on the same line as their label (stacked only in very narrow cells);
  `low` removes the sliders and gears, leaving legend rows (supply rows keep their enable checkbox).
  `CenteredSlider` reads it from the store itself.
- `CenteredSlider` rows respond to their cell width (CSS container query), not the screen: below 28rem the
  name goes above the axis. In the parameter panels each top-level row has its own line at half width (`HalfRow`) and an
  expanded group's items go in two columns (`GroupCell`).
- Save / open / duplicate / compare / reset, and the **target year** selector, live in a modal opened by the ⚙
  button at the far left of the top bar (both tabs); the action runs in the same click so file pickers still work.
- **Demand sectors** (every preset, the order of `catalog.json`): residential, commercial, industry, heat/cooling residential,
  heat/cooling commercial, industrial heat, transport, AI/data centres, water, agriculture, Palestinian Authority (`pa`).
  The three heat sectors were split out of residential / commercial / industry with the catalogue's `split` shares (electricity,
  fuels, gas) and the parent's growth, curve and load factor, so the totals didn't change; `upgradeDemand` does the same split
  for an old scenario that lacks them. Transport has seven `subSectors` (private, public, freight, special and agricultural vehicles,
  heavy equipment, aviation, shipping; the last two added for the demand workbook, `upgradeDemand` appends missing ones with
  zero shares; `elecShare` / `fuelShare` of the sector's base, optional own `growthRate`, edited behind the transport gear); the
  sector's electricity is their sum (`sectorTotalTWh`, `projectSubSectors` in `model/demand.ts`). Expanding the transport group
  (`sector:transport`) splits its layer into the sub-sectors (fuels stay one layer); old `transportExpanded` state migrates to it. Measures: low 10%/10%, medium 7%/7%, high 3%/3% (efficiency/saving, on top of the demand workbook's values). `upgradeDemand` runs on
  persisted state and `setScenario`: adds missing baseline sectors (baseline order) and gives a scenario without
  a `measures` field the baseline's (explicit values are kept).
- **Supply sources** (every preset, the order of `catalog.json`): gas, LNG import, gas with CCS, coal, ground-based PV (`solar`),
  agro-PV, rooftop PV, CSP, wind, deep geothermal, battery storage, pumped hydro, nuclear, fusion, electricity import,
  fossil-fuel import, clean-fuel import, hydrogen import, hydrogen power plants, green hydrogen, blue hydrogen, waste-to-energy,
  other. Together with the sectors they are the **union** of the dashboard's and the OSeMOSYS model's options (`catalog.json`;
  `catalog.test.ts` checks every preset matches it and every item has a colour, sample trilemma scores, a cap and Gantt tasks).
  The newer ones start disabled, except pumped hydro and the fossil-fuel and clean-fuel imports (on in every policy, so the optimiser may use them), and in
  `tested` also the hydrogen import, gas CCS, rooftop solar and green hydrogen; deep geothermal and fusion are off in every policy.
  `upgradeSupply` runs on persisted state and on `setScenario` (open/duplicate): it renames the legacy `import`
  source to `importElectricity` (keeping its values) and adds missing baseline sources, in baseline order.
- Sector and source colours are fixed in `components/charts/palette.ts`; add new keys there.
- **Shared helpers before new ones:** number/text formatting in `utils/format.ts`, small math in `model/math.ts`, unit constants in `model/units.ts` (`W_PER_KW`, `J_PER_MWH`, `G_PER_KWH` too), the KPI cards' years in `model/kpis.ts` `kpiYears`, "is the run active" in `pages/optimize/runText.ts`, colours with a name in `charts/palette.ts` (`NEUTRAL_GRAY`, `FINAL_USE_COLOR`), error notifications in `utils/notify.ts`, dropping a key in `utils/omit.ts` (no `void _x` workarounds), ECharts
  theme and text measurement in `charts/echartsCore.ts`. UI strings that quote a model constant take it as a parameter
  (e.g. `autofill.explain(AUTOFILL_STEP_YEARS, FIRM_CREDIT_MIN)`), so the text follows the code.
- Code style: single quotes, 2-space indent, lines up to ~120 characters (there is no Prettier config, so don't run
  Prettier with its defaults). Exported functions, components and types get a short JSDoc comment.
- **Code comments are in English** (JSDoc and inline), both TS and Python, even though the UI is Hebrew/RTL and all
  user-visible strings live in `src/i18n/he.ts` in Hebrew. When touching a file whose existing comments are still in
  Hebrew, translate the ones you touch to English rather than adding new English comments next to old Hebrew ones.
- **Refresh the Artifact after visible changes.** After any change with a visible effect (UI, charts, texts, styles),
  rebuild (`npm run build`) and republish the claude.ai Artifact (see **Where to view it**) in the same task, without
  being asked.
- Baseline data is **sample data**: the UI labels it as such. It lives in `src/data/` (bundled
  and validated at import) rather than `public/data/` as the design doc first proposed.

## Where to view it

- **Google Cloud Run** (the full app with the server; set up once with `deploy/cloud-run/SETUP.md`, then deployed by
  `deploy-cloud-run.yml`): the service URL is in the deploy run's summary. Scales to zero; cold start about 10–20 s.
- **GitHub Pages** (once Pages is enabled with Source = GitHub Actions; deploys from the default branch):
  https://shahardo.github.io/EnergyFollowupDashboard/
- **claude.ai Artifact** (private): built from `dist/`. The page is a copy of `dist/index.html`
  without the document skeleton, with `dist/assets/*` published alongside. Republish after each
  change with a visible effect (see the **Refresh the Artifact** convention). Always publish **every** file in `dist/assets/` and remove the old names: the vendor chunks
  (`mantine-*`, `echarts-*`) and the CSS can get new hashes too, and a missing chunk leaves a blank page.

## Version and build stamp

The version is `<release>.<NNN>` (now `0.2.NNN`; package.json holds the release as `0.2.0`). `scripts/version.mjs`
(`RELEASE`, `RELEASE_BASE` = main's head when the release started) counts the `Merge pull request` commits since
`RELEASE_BASE`, +1 when HEAD isn't itself a PR merge, so a branch build shows the number its PR gets and main shows the same
number after the merge; every merged PR raises it by one with no version commit. Order: env `BUILD_VERSION` → file
`build-version.txt` (gitignored; the Cloud Run deploy writes it, since Cloud Build gets no `.git`; the Dockerfile copies it
with an optional glob) → git → `<release>.000` (with a warning on stderr). CI and the deploy check out with `fetch-depth: 0` so git can count, and PRs must be merged with a **merge commit** (not squash or rebase), or the count stops rising.
`vite.config.ts` puts it in `__APP_VERSION__`, with `__BUILD_DATE__` / `__BUILD_TIME__` (Israel time), and `App.tsx` shows
`build 0.2.001 dd.mm.yyyy HH:MM` in small gray text at the top left of the page, under ⚙ (`.build` in `TopBar.module.css`;
a physical `left`, since its own `direction: ltr` would flip a logical inset). To start a new release, raise `RELEASE`
and set `RELEASE_BASE` to main's head.

## Saved files

Envelope: `{ schema: 'energy-dashboard/v2', kind: 'demand' | 'supply' | 'projects', savedAt, data }`, in SI units.
`data.preset` (optional) says which preset slot a demand / supply file belongs to; supply files may also carry
`demandPreset` (the demand preset they were fitted to).
Extensions: `*.demand.json`, `*.supply.json`, `*.projects.json`. Opening a file (button or drag-and-drop anywhere
in the window) detects its `kind` and loads it into the matching store.

**v1 files still open:** `scenarioFiles.ts` validates a `energy-dashboard/v1` file with the old schemas
(`src/schema/v1.ts`) and converts it with `src/io/migrateV1.ts` (TWh → J, GW → W, MW → W, % → fractions, field renames;
sources get their economics from the matching preset through `upgradeSupply`); persisted v1 state is migrated the same way
(persist versions: supply 6, projects 5, priority 2; demand state from before version 6 is replaced by the workbook presets). The server does the same (`energy_model/migrate.py`).

Field names say what they are (v1 → v2): sector `baseTWh` → `baseEnergy` (J), `growthPct` / `efficiencyPct` →
`growthRate` / `efficiencyRate`, `nonElectric { fuels, gas, growthRate }`, measures `{ efficiency, saving }` (0..0.4),
source `capacityGW [{year, gw}]` → `capacity [{year, power}]` (W), `maxGW` → `maxPower`, planParams `slope / rate / step / base`
(W) and `share`, project `mw` → `power` (W), `progressPct` → `progress`, trilemma `feasibilityPct` → `feasibility`.
Supply sources may carry economics (all optional): `capitalCost` ($/W), `fixedCost` ($/W/yr), `variableCost` ($/J),
`operatingLife` (yr), `efficiency`, `inputFuel`, `emissionFactor` (kg CO₂eq/J), `earliestYear`, `realisticYear` (priority tab only: the conservative start year), `profile`, `landUse` (m² per W), `landUseImprovement` (fraction per year).
`fuel.ts` reads `efficiency` / `emissionFactor` / `inputFuel` from the source (tables only as fallback).
Demand sectors may carry `endUse` (all optional, per carrier `electricity` / `fuels` / `gas`): `efficiency` (fraction relative to the electric technology),
`capitalCost` ($/W of useful output), `fixedCost` ($/W/yr), `operatingLife` (yr), `capacityFactor`; missing = the sector kind's value.

Deviations from the design doc: `SupplySource` has a `renewable: boolean` field, which `computeGap` uses for the renewable
share, and an optional `maxPower` (auto-fill cap). Projects files hold `{ id, name, asOf, projects }`: one `asOf` for the
whole list instead of one per project. Each item is a task in the Gantt row of its `channel` (source); `power` is optional.

## Status

**Phase 1 (MVP): done.** Demand screen (stacked areas, per-sector growth sliders, advanced panel,
TWh/GW), supply screen (per-source toggle, GW anchor points, CF, capacity credit, retire year,
red gap area, energy and peak coverage, renewable share), target year, save / save-as / open /
duplicate / reset, drag-and-drop open, localStorage autosave, mismatch warning between supply
and demand scenarios.

**Phase 2 (advanced supply): done.** Auto-fill with a priority list (include/exclude per
source, per-source `maxGW` cap, undo), scenario comparison overlay on both charts, CSV and PNG
export of each chart.

**Phase 3 (tracking): done.** Gantt grouped by channel with status colours, "as of" date, filters by
channel / status / owner, project editor (add, edit, delete, milestones, status override), channel
cards vs. supply targets, save/open `*.projects.json`, CSV/PNG of the Gantt. Sample projects are
fictional and labelled as such.

**Combined planning page: done.** Demand and supply side by side, each with its panel below;
centred "axis" sliders with the 2050 value at the side; energy efficiency and energy saving as a
striped band at the top of the demand curve; supply gap left white; source details behind a gear;
auto-fill moved to the bottom and collapsed by default (state in `uiStore.autofillOpen`).
Parameters in two columns under each chart; file actions in a ⚙ modal (cards per action, demand | supply
buttons); auto-fill renamed to auto-adjust and now also scales supply down proportionally when it exceeds
demand, with a two-column include list instead of drag-and-drop; efficiency and saving moved to the supply
panel; supply sources extended (LNG, nuclear, fusion, deep geothermal, hydrogen import; import split three ways).
Three-level detail control (full / sliders only / legend only), shown as three dots. The efficiency/saving
band moved from the demand chart to the supply chart. Medium detail keeps sliders inline; efficiency and saving
start at 7%; ▶ on the collapsed auto-adjust panel; target year moved into the ⚙ modal; Palestinian Authority
demand sector. KPI cards show both the target year and 2050; ▶ sits just left of the auto-adjust title.
Two real tabs (outline style) under the title row; legends below the charts in two rows; three demand presets
(low/medium/high) and three supply presets (reference/declared/tested) in dropdowns, each keeping its own edits;
units button reads "TWh/y". Tabs moved into the title row (controls at the far left, active tab gray and merged into
the gray page); 9 supply presets, three per demand preset, each meeting its demand. Preset selectors moved into the
chart cards' title rows; units control gained שעט"ן (primary energy) and BCM (gas consumption). Efficiency and saving
(band and sliders) moved back to the demand side.

**Energy-sources Gantt: done.** The tracking tab's projects Gantt became a Gantt of the 14 supply sources with
labelled task boxes, extra lanes for overlapping tasks, no "add" button (click edits a task), and source cards
showing task progress and the new-GW target. Source cards moved below the Gantt, with a 2035/2040/2050
reference-year control that scopes them to the tasks due by that year. The cards then moved into the Gantt itself:
a compact KPI box (name, status pills, % + bar) at the right of each source's rows, with a rotated new-GW target box.

**Energy trilemma tab: done.** A card per supply channel with its trilemma triangle (security / affordability /
sustainability, 0–10) and feasibility %, colours fading towards light gray as feasibility drops (sample values).
Weighted trilemma score at each card's top left; coloured inset squares in the scenario selectors; units control
grouped and coloured by category (energy / electricity / gas).

**Feasibility pyramid: done.** A fourth tab (later merged into the trilemma tab as its 3D view) with a 3D pyramid per channel: trilemma triangle as base,
feasibility as height, a ticked height axis, solid colours. Drag in any card (or arrow keys) rotates all the pyramids
together about the feasibility axis (left/right) and tilts the axis toward the viewer (up/down).

**Channel priority tab: done.** Weights (emissions / price / security / feasibility) rank the 14 channels; an ideal
supply curve is built from the existing fleet by the ranking, with a feasibility threshold for new build, early
retirement of low-merit fleet, editable scores / feasibility / caps, KPIs vs. the active scenario, and "apply" (with undo).
Per-channel start years (earliest / realistic, slid by the feasibility weight) keep long-lead channels out until then.

**Scenario planning tab: done (since merged into the plan tab, see below).** Tab renamed to "תרחישי ביקוש ואספקה"; non-electric demand (fuels, direct gas) per sector;
transport split into electricity / fuels in שעט"ן; new "תכנון תרחישים" tab with a sectors / energy-carriers view and a
rule-based supply (solar slopes, import steps, geothermal / fusion ramps, gas and fossil fuels as the remainder).

Follow-up: policy menu on the new tab's supply chart (shared with the plan tab), slower geothermal, distinct fusion colour,
supply curtailed so it never goes above the demand lines.

Linked tabs: one supply for both (rules in `SupplyScenario.planParams`, presets rebuilt from the rules); the demand chart
shows final energy, independent of supply.

Demand and supply charts share the same Y-axis top on the two planning tabs.

**Python backend and OSeMOSYS: done.** The union of the dashboard's and the OSeMOSYS Israel model's sectors and
sources (shared catalogue, heat sectors, transport sub-sectors, 8 new sources; fusion, geothermal, data centres, PA…
added to the model as an overlay); the Python engine with golden parity; FastAPI with saved scenarios and background
OSeMOSYS runs; the optimisation tab; Docker image and Hugging Face Space deployment with a dataset mirror for state. Hosting moved to
Google Cloud Run (free tier; solves run inside the request) when Hugging Face made Docker Spaces paid; the state mirror
moved too, from a private HF dataset to a Google Cloud Storage bucket (no secret needed: the service authenticates as
its own Cloud Run service account).
Not done: OpenAPI-generated TS types (the client's types are hand-written), the priority tab's "apply" on the server
(it already has the ideal curve in the browser), green / blue hydrogen in the scenario-planning fuel mix, logins.

**One dataset in SI: done.** Schema v2 (J, W, kg, m³, $, fractions; v1 files and state migrated), economics on every supply
source, both engines in SI (goldens kept), and the OSeMOSYS model generated from the dashboard's files alone
(`energySystem.json` holds the end-use chain, fuel imports and system parameters; the vendored osemosys_israel copy and the
overlay are gone), with an export in osemosys_israel's layout and the end-use carrier mix on the optimisation tab.

**Optimisation tab follow-up: done.** Live solver output (offset-based log endpoint, 1 s polling), rotating-triangle
handles for the output and a new run-parameters panel (parameters saved with every run); the trilemma and pyramid tabs merged
into one with a 2D/3D toggle.

**Chart view selector and table export: done.** Every demand/supply chart's title shrank to "ביקוש לפי:" / "אספקה לפי:"
followed by a view `Select` (`ViewSelect.tsx`) in place of the old fixed title suffix and the scenario-planning tab's
top-bar "תצוגה" toggle (removed): demand switches between מגזר and מקור אנרגיה, supply between ערוץ אספקה and the new
אנרגיה סופית (collapses the per-source stack to the same electricity/fuels/gas carrier colours as demand's carrier view,
computed on the fly — not a stored series), both persisted in `uiStore` and shared by every tab. Every `ChartCard` gained
a **טבלה** button (parses the chart's own CSV text into a table modal). Default units changed to `toe` (אנרגיה/שעט"ן) and
default detail to `medium`.

**Energy-unit menu, optimisation charts, run management: done.** The total-energy charts' Y-axis name became a menu
(מיליון שעט"ן / PJ / TWh, shared); the optimisation tab shows final energy, generation, capacity and emissions (new, by
source) in a 2×2 grid; OSeMOSYS runs can be renamed and deleted (also from the bucket mirror).

**Two detail levels: done.** Demand main sectors / carriers and supply categories / carriers, each expandable with a
triangle handle into its items, in the parameter panels (aggregate group sliders) and the charts (shades of the group's
colour), on the plan, priority and optimisation tabs, with one shared expand state.

**Demand from the demand-model workbook: done.** Yearly demand series per sector / sub-sector (both engines), the three
demand presets rebuilt from `data/demand-model-for-bi.xlsx`, aviation and shipping transport sub-sectors, and import /
export of demand workbooks (.xlsx) from the ⚙ modal or by drag-and-drop.

**Parameter unification, step 1 (caps and start years): done.** A channel's cap and start year are now one field each on the
supply source (`maxPower`; `earliestYear` + new `realisticYear`), shared by the plan tab's gear, the priority table (which no
longer keeps its own copies in `priorityStore`) and OSeMOSYS. **Step 2 (channel registry): done.** The static per-channel data (label, renewable,
CF, credit, economics, start years, trilemma scores, sample potential) moved into `catalog.json`; the policy templates keep only what a
policy varies, and both fit scripts merge the catalogue in (`withChannelDefaults` / `with_channel_defaults`), so the nine presets and the
goldens are unchanged. **Step 3 (one channel editor): done.** The plan tab's ⚙ gear now also edits the channel's trilemma scores and feasibility (`priorityStore.scores`, the
same values the priority table and the trilemma tabs read), so the gear is the one place that shows every per-channel parameter.
**Step 4 (sector end-use parameters): done.** A demand sector can carry `endUse` (per carrier: efficiency, capital and fixed cost,
operating life, capacity factor), which overrides its kind's values in `energySystem.json` in the OSeMOSYS model (both engines' schema,
`build.py`, `solve.py`) and is edited in the sector's ⚙ gear (only sectors whose carrier mix the model chooses: heat / cooling,
industrial heat, transport). The presets carry none, so results are unchanged. This gives sectors what supply channels already had:
their model parameters live in the scenario and are editable.
What was left out of the unification on purpose is listed under **Deferred work** at the end of this file.

**Unified supply tab, phases 1 and 2: done.** The two planning tabs became one: a free / demand-limited supply switch, one
control per channel (rule or points, "מותאם"), new KPI cards (max gas capacity, cumulative gas BCM), a coverage panel, undoable rule
edits, and a rate-limited gas filler. Phase 3 (audit WP-16): `ruleMatches`, `planParamsFromRules` / `planParamsOf` and the legacy per-group view are gone; the fuel mix is read from the rules.

**Solar channels and land use: done.** The 30% / 40% panel channels were replaced by three PV channels (fields, rooftop, agro-PV; the
legacy keys map to rooftop / agro-PV in old plan params and v1 files), and every supply channel got a land-use footprint (m²/W) with a
yearly improvement for PV, a land-use KPI card and gear fields (see **Land use**).

**Model assumptions, phase 1 (LCOE and the technology table): done.** `lcoe.ts` + Python twin + goldens (`lcoe` at three carbon paths) +
tests (hand-computed fixture, textbook CRF form, rising path, held-flat tail, break-even, and `test_lcoe.py` recomputing each LCOE from the OSeMOSYS
model's own PJ / GW / $M parameters), the table on the optimisation tab and the gear header.

**Model assumptions, phase 2 (carbon-price path and system overrides): done.** `SystemOverrides` (Zod + Pydantic + `npm run schema`), `RunRequest.system`, `build.effective_system`, the
per-year CO₂ penalty, the carbon charge split out of the reported cost, saved parameters with the per-year price, `modelStore`, the "מערכת ומחירים" box with the path editor and
preview. Tests: `test_system_overrides.py` (merge, flat path = the old scalar, rising path year by year, overrides in the model and the saved parameters, validation / 422, and a real
solve: nuclear is not built at $0 or 0.4× its break-even price against gas and is built at 2.5×; objective + carbonCharge = the solver's objective), `modelStore.test.ts`,
`carbonShape.test.ts`, `paramTables.test.ts`. Differences from the plan: the shapes live in `carbonShape.ts` (not `lcoe.ts`, which has a Python twin), the preview is an inline SVG
(not ECharts), a path's years are validated to 2000..2100 (not to the model's years: a point beyond the horizon is harmless), and the gear header shows the LCOE at the saved carbon
price without the "change" link. Phase 3 (post-run "not chosen" list, run-list label suffix, break-even hints) is in the plan and not started.

**Electricity import in OSeMOSYS: done.** Ceiling in every run mode, output-rise limit, listed under the import group, sample opex 90 $/MWh (2.5e-8 $/J).

**Emissions target, carbon removal and implied carbon price: done.** A run parameter `emissionTarget` (net CO₂ in the horizon year, % of the base year), shown next to the carbon price in the collapsed "הנחות המודל" header and edited in the system box; `CDR` (carbon dioxide removal, default $100/t, editable path) fills the gap to the target; the run reports the carbon price that achieves it (the dual of the cap) in the emissions chart panel. Tests: `test_emission_target.py` (real solves), `modelStore` / `systemWorkbook` / `paramTables` / `carbonShape` / demo tests. The system workbook has rows `emissionTarget` and `cdrPrice`. Not done: a cap on the removal volume, removal's own energy use, the target in the osemosys_israel export.

**Not yet built:**
- Phase 4: hourly profile, sensitivity analysis.
- Playwright e2e tests (the save → open → same results flow was verified manually).
- Left over from the audit remediation (5 critical, 15 major, about 90 minor findings, all 28 work packages done, see
  [`docs/AUDIT-REMEDIATION-PLAN.md`](docs/AUDIT-REMEDIATION-PLAN.md) and its tracker for the exceptions): a coverage floor (the baseline
  is in the commands table), and the `npm audit` findings that remain, which all come in through `exceljs` (glob, unzipper, uuid; the fix
  is an older ExcelJS) and are only reachable when a demand workbook is opened. Every other dependency is on its latest major except
  TypeScript, held at 6.0 because typescript-eslint allows `<6.1` (`.github/dependabot.yml` ignores 6.1+ until it supports 7).
  The `audit-project` skill (`.claude/skills/audit-project/`) re-runs the read-only audit.

Known quirk: in this container's headless Chromium, a Hebrew download filename falls back to
`download`. English names keep their name; not yet checked in a regular browser.

## Open modeling decisions

Not bugs: choices that were deferred on purpose. Decide them before changing the code in question.

**1. Two definitions of peak demand (dashboard vs OSeMOSYS), linked only by `reserveMargin = 1.45`.**
- *Dashboard:* each sector has a `loadFactor`; peak = energy / (`SECONDS_PER_YEAR` × load factor); total peak = the **sum** of the sector
  peaks (`model/demand.ts` / `demand.py`). It drives peak coverage, auto-fill, the gas refill (`refillGas`), the priority tab and the KPIs.
  Firm capacity (power × `capacityCredit`) must be ≥ this peak, with **no reserve**.
- *OSeMOSYS:* `loadFactor` is **not read** by `build.py`. Each demand kind has a shape over the six timeslices
  (`energySystem.json` `demandProfiles`: only `fixed` and `heatCool`; other kinds follow the year split), and firm capacity must be
  ≥ the highest timeslice's electricity production × `reserveMargin`. The 1.45 mixes two things: the peak-to-timeslice-average ratio
  (~1.25, since the slices are averages) and a 15% planning reserve.
- *Measured (medium demand, electricity, gross):* dashboard peak 15.1 GW in 2025 and 38.1 GW in 2050 (1.69× / 1.70× the mean);
  the model's highest timeslice is 11.7 / 28.2 GW (1.31× / 1.26×), so its firm need is 17.0 / 40.9 GW (1.90× / 1.83×). They land
  within ~7–13% of each other only because 1.45 was tuned for today's sector mix.
- *Consequences:* editing a sector's load factor in the gear changes the dashboard but not an OSeMOSYS run (and a profile edit does
  the reverse); the match drifts when the mix shifts (e.g. data centres: load factor 0.85 means peak 1.18× the mean, but the model gives
  them the `fixed` shape, 1.26×); and "peak covered 100%" on the dashboard (no reserve) is not the same test as the model's (15% reserve).
- *Proposed (not done):* keep both, but derive the model's requirement from the dashboard: per year, factor = dashboard peak × 1.15 ÷
  the model's highest-timeslice production, so load-factor edits reach the model and the reserve means one thing. Medium 2050 would
  need ~43.8 GW instead of 40.9 GW (~7% more), so OSeMOSYS results shift: a modeling decision. Open: whether tz-osemosys accepts a
  reserve factor per year; if not, scale the demand profile instead. The alternative is to leave both as they are and keep 1.45 as the
  documented link.

## Deferred work (parameter unification)

Left out of the channel / sector unification on purpose (steps above), each with the reason and what it would take. None blocks anything.

1. **Plan rules as a trajectory on the channel: mostly done** (WP-16). Rules live on the sources, attached or detached explicitly, the fuel
   shares are read from the two import sources' rules, and `ruleMatches` and the round trip through `ScenarioPlanParams` are gone. What
   remains: `planParams` is still in the Zod schema (read-only, to open an old file) and `planPresets.json` keeps the fit's authoring input in
   the legacy per-group shape; dropping them is a file-format change, to do with another reason to change it.
2. **One key, two meanings.** `importFossil` / `importClean` / `hydrogenImport` are both power technologies and the final-use fuel bands;
   the UI patches it with a "(חשמל)" label suffix (`label` in `SupplyChartLimited`), and `he.scenarioPlan.sources` repeats names that
   the catalogue and the scenario already hold. Fix: an explicit carrier on the channel; do it with item 1.
3. **Scores and priority options are not in scenario files.** `priorityStore` (localStorage) holds the edited trilemma scores, weights and
   options, so the server and exported files never see them. Option: store scores as per-scenario overrides of the catalogue's `trilemma`.
4. **Compact scenario files.** Presets and saved files still carry fully resolved sources (the catalogue's `defaults` merged in). Storing
   only the differences would shrink them and allow "reset this field to the default", but both engines would resolve on load and save.
5. **Demand side.** (a) One carrier shape per sector: electricity has `baseEnergy` / `growthRate` / `curve`, fuels and gas share
   `nonElectric.growthRate`, and a yearly `series` changes what `growthRate` means. (b) Sub-sector shares exist in both `catalog.json` and the
   scenario, and the heat sectors' `split` is applied once into the presets. (c) Measures are global only, with no per-sector override.
   (d) `electrifyOffset` (2.5) duplicates the transport fuels efficiency (0.4) in `energySystem.json`; it matters only for a sector
   without a series, and no preset has one. All need a demand schema change in both engines.
6. **Caps.** Clearing a cap in the priority table returns to the catalogue's sample `potentialGW`, so a channel that has one cannot be set
   to "no cap". The presets also build more than some potentials (fusion about 5 GW against 2 GW). Decide whether a potential is a
   physical limit (then the presets and auto-fill should respect it) or only a priority-tool default.
7. **One-time effect.** Caps and start years edited in the priority tab before they moved onto the sources were not migrated; those local
   edits are ignored now (scores are kept).
