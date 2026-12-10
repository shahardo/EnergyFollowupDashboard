# Plan: audit remediation (all findings of the 2026-12-09 project audit)

Status: **done: all 28 work packages (Phases A, B and C) are on the branch**, see the tracker in section 9. Written 2026-12-09, after the read-only audit run with the `audit-project` skill (three parallel
reviews: frontend `src/`, backend + CI/Docker, engine + config + tests). The audit itself changed nothing. Lint, typecheck and
the 329 Vitest tests pass today, and `ruff` is clean.

## 1. Why and scope

The audit found 5 critical, 15 major and about 90 minor issues. This plan covers **all of them**, ordered by severity:

- **Phase A, critical (C1–C5):** WP-1 to WP-4. Fix first, one small PR each.
- **Phase B, major (M1–M15):** WP-5 to WP-17.
- **Phase C, minor:** WP-18 to WP-28, grouped by area so each PR touches one layer.

Rules for reading it:

- IDs (C1, M1, …) match the audit report. Minor items are numbered inside their work package (e.g. `WP-19.3`).
- Findings marked *(uncertain)* must be reproduced first. If they do not reproduce, close them with a note in the PR and do not change code.
- Effort: **S** ≤ half a day, **M** about one day, **L** two to three days.
- Non-goals: no new features, no change to the dashboard's calculation results (the goldens must stay identical unless a package says otherwise), no change to the saved-file format unless a package says so.

## 2. Working rules (apply to every work package)

- **One PR per work package**, on a branch named after it. Wait for green CI (lint, test, build, python, docker) before merging; per CLAUDE.md no extra approval is needed to open or merge a PR.
- **Test first.** Each fix gets a regression test that fails before and passes after. For UI-only fixes, test the store or pure function (the repo has no component tests).
- **Two engines, one result.** A change in `src/model/` is mirrored in `backend/energy_model/`, then `npm run goldens` and `npm run test:py`. A schema change goes Zod → `npm run schema` → `backend/energy_model/schema.py`.
- **Checks before every PR:**
  - TypeScript: `npm run lint`, `npm test`, `npm run build`.
  - Backend: `npm run test:py`, `cd backend && .venv/bin/ruff check . && .venv/bin/ruff format --check .`, `python -m energy_model.fit_presets --check`.
- **Visible UI change:** rebuild and republish the Artifact (CLAUDE.md convention).
- **CLAUDE.md** is updated in the same PR when a behavior, command, layout or schema it describes changes.
- **Comments in English.** Hebrew comments in a file you touch are translated in that PR.
- Do not mix refactors into fix PRs.

## 3. Overview

| WP | Sev. | Findings | Area | Effort | Depends on |
|---|---|---|---|---|---|
| WP-1 | 🔴 | C1, C2 | Backend: bound inputs, fail-closed auth | S | none |
| WP-2 | 🔴 | C3 | Backend: runner survives errors | M | none |
| WP-3 | 🔴 | C4 | Backend: corrupt state files | S | none |
| WP-4 | 🔴 | C5 | Frontend: stop silent loss of edits | M | none |
| WP-5 | 🟡 | M4 | CI/deploy: deploy identity, SHA pins | S | none |
| WP-6 | 🟡 | M6 | Backend: stop leaking internals | S | WP-2 |
| WP-7 | 🟡 | M1 | Backend: no locks across I/O | M | WP-2 |
| WP-8 | 🟡 | M2, M3 | Backend: retention, queue cap, log tail | M | WP-3, WP-7 |
| WP-9 | 🟡 | M7 | Frontend: error boundary | S | none |
| WP-10 | 🟡 | M8 | Frontend: OptimizePage polling races | M | none |
| WP-11 | 🟡 | M9 | Frontend: validate server data | M | WP-4 |
| WP-12 | 🟡 | M13 | Engine: gas filler zero credit / CF | M | none |
| WP-13 | 🟡 | M5 | Reproducible installs | M | none |
| WP-14 | 🟡 | M10, M11 | Frontend performance | S | none |
| WP-15 | 🟡 | M12 | Frontend: split big files | L | WP-10, WP-11, WP-14 |
| WP-16 | 🟡 | M14 | Engine: retire the legacy `planParams` view | L | WP-12 |
| WP-17 | 🟡 | M15 | Frontend: store coupling | M | WP-4 |
| WP-18 | 🔵 | backend minors: API and store | Backend | M | WP-1, WP-3 |
| WP-19 | 🔵 | backend minors: runner and solver | Backend | M | WP-2, WP-7 |
| WP-20 | 🔵 | backend cleanup | Backend | S | WP-18 |
| WP-21 | 🔵 | CI, Docker, repo hygiene | Infra | S | WP-5, WP-13 |
| WP-22 | 🔵 | frontend correctness and error handling | Frontend | M | WP-10, WP-11 |
| WP-23 | 🔵 | frontend security in depth, file handling | Frontend | S | none |
| WP-24 | 🔵 | frontend cleanup, i18n, perf nits | Frontend | M | WP-15 |
| WP-25 | 🔵 | engine edge cases (both engines) | Engine | M | WP-12 |
| WP-26 | 🔵 | engine cleanup, layering | Engine | M | WP-16, WP-25 |
| WP-27 | 🔵 | tests and coverage tooling | Both | M | WP-25 |
| WP-28 | 🔵 | docs drift, comment language | Docs | M | all others |

Suggested order and parallelism:

- WP-1 to WP-4 first. WP-1, WP-2, WP-3 are backend and can run in parallel with WP-4 (frontend).
- Then WP-5 to WP-14, in table order (backend and frontend tracks in parallel).
- Then the refactors WP-15 to WP-17.
- Phase C last. The WP-28 docs pass goes at the end so it describes the final code.

Rough total: 8 S, 15 M, 3 L, about 25–30 working days.

## 4. Decisions to confirm (a default is chosen; change it if you disagree)

| # | Decision | Default |
|---|---|---|
| D1 | Compute routes (`/api/series`, `plan-supply`, `auto-adjust`, `apply-plan-rules`, `ideal-supply`): require the run token or only bound the inputs? | **Bound the inputs** (WP-1). Requiring a token would break the browser's server-side auto-adjust for visitors. Revisit if abuse shows up. |
| D2 | The run log is open to unauthenticated readers (the live view needs it). Keep it open? | Keep it open; strip tracebacks from the `error` field (WP-6) and redact absolute server paths in the log text. |
| D3 | Run retention policy. | Keep the newest 200 runs and anything older than 30 days only if it has a name. Queue cap 20. (WP-8) |
| D4 | How to lock Python dependencies. | A `backend/constraints.txt` (pip-compile output) used by the Dockerfile and CI; no new tool in the dev loop. (WP-13) |
| D5 | Hebrew comments in about 70 files. | Translate when touching a file (the repo's rule), plus one mechanical sweep PR at the end (WP-28), no behavior change. |
| D6 | Hebrew strings in `io/` (file errors, CSV headers). | Move error messages to `he.ts`. Keep CSV headers as is, because they are the file format; document that. (WP-24) |
| D7 | `CLAUDE.md` is about 109 KB. | Fix the stale facts now (WP-28); split into topic files only if you ask for it. |

---

## 5. Phase A — Critical

### WP-1 · Bound the compute inputs and fail closed on auth (C1, C2) — S

**Problem.**
- C1: the five compute POSTs (`backend/api/routes/compute.py:53,60,73,80,87`) are open, and `baseYear`, `horizonYear` and `SourceRule.start` are unbounded `int` (`schema.py:95-96,161`). `year_range` (`core.py:21`), `demand.py:118,131`, `plan.py:48` and `rule_capacity` (`plan.py:150`) loop over the range, so one request with `horizonYear=2e9` pins the instance. The `/runs` submit route has the same unbounded years.
- C2: `api/deps.py:36,52` reads `RUN_TOKEN` with `or None` and skips the check when unset, so an empty value leaves every write route open.

**Steps.**
1. `schema.py`: use a bounded `Year` (2000..2100, same as the Zod `Year`) for `baseYear`, `horizonYear`, `SourceRule.start` and every other year-like field (`earliestYear`, `realisticYear`, `retireYear`, capacity and series point years, `sMidYear`). Add `max_length` to the lists (sectors, sources, sub-sectors, capacity points, series points, projects). Add a validator `horizonYear >= baseYear`.
2. If Zod lacks a matching `.max()`, add it there too, run `npm run schema`, and keep the field-by-field comparison test green.
3. Per D1: leave the compute routes open (bounded now). No `require_token` change.
4. `deps.py`: when `K_SERVICE` (Cloud Run) or `RUN_IN_REQUEST` is set and the token is empty or whitespace, raise at startup with a clear message. Local dev (no `K_SERVICE`) still runs without a token, and `/api/health` keeps showing `tokenRequired`.

**Tests** (`backend/tests/test_api.py`, `test_schema.py`).
- Every compute route and `/runs` returns 422 for `horizonYear=2000000000` and for `start=-10**9`; oversized lists return 422.
- The app factory fails with `K_SERVICE` set and an empty or blank `RUN_TOKEN`, and starts with a token or locally.

**Done when:** the new tests pass, `npm run test:py` and ruff are clean, and the schema comparison test still passes.

### WP-2 · The run queue survives errors (C3) — M

**Problem.** `api/runner.py:162-174` (`_loop`) has no try/except. `_finish` (`:144` `json.loads`, disk-full in `save_result`) or `_start_next` (corrupt run file, `proc.start()`) can raise and kill the daemon thread. `self._active.pop(rid)` runs before `_finish`, so the run stays `running`, and `submit` keeps accepting jobs that never start.

**Steps.**
1. Wrap each loop iteration in try/except; log and continue.
2. Wrap `_finish` per run: on failure mark that run `failed` with a short message, and always remove it from `_active` in a `finally`.
3. Wrap `_start_next` per run: a run that cannot start is marked `failed` and the next queued run is tried.
4. Add a liveness check in `submit`: if the loop thread is not alive, restart it.

**Tests** (new `backend/tests/test_runner.py`, using a fake store and fake processes).
- A `save_result` that raises marks the run failed and the next queued run still starts.
- A corrupt run file does not kill the loop.
- A dead thread is restarted on the next submit.

### WP-3 · Corrupt or partial state files (C4) — S

**Problem.** `api/store.py:183-187` (`Store._read`) only catches `FileNotFoundError`. `list_scenarios` (`:205`), `list_runs` (`:287`) and `fail_interrupted` (`:330`) have no guard, and `fail_interrupted` runs unguarded in `lifespan` (`main.py:42`). One bad file gives a Cloud Run crash loop.

**Steps.**
1. `_read`: catch `ValueError` and `OSError`, log, rename the file to `<name>.corrupt` (quarantine: not listed, not uploaded) and return `None`.
2. List functions skip `None`.
3. `lifespan`: wrap `fail_interrupted` in try/except with a log line.
4. `fail_interrupted` no longer uses `limit=10_000` (see WP-19.9); iterate all run files.

**Tests.** A truncated JSON in the state dir: startup succeeds, list endpoints return the other items, `GET` of the bad id returns 404, and the quarantined file exists.

### WP-4 · Stop silent loss of the user's edits (C5) — M

**Problem.**
- `components/controls/SourceDetails.tsx:84-99` (`econ()`) allows `min={0}`, but the schema requires `operatingLife` `.int().positive()` and `efficiency` `.gt(0)` (`schema/index.ts:228,230`). A 0 is persisted, the next load fails `SupplyScenarioSchema.safeParse`, and `store/supplyStore.ts:298-303` replaces the **whole scenario** with the preset.
- `store/priorityStore.ts:98-100` is all-or-nothing despite its "field by field" comment; `projectsStore.ts:49,58-59` and `compareStore.ts:30-35` also reset to defaults. The stored blob is overwritten with no backup.

**Steps.**
1. **Inputs.** Export the limits from the schema (for example `ECONOMICS_LIMITS`: `operatingLife` ≥ 1 integer, `efficiency` in (0, 1], costs ≥ 0). `econ()` uses them for `min` and clamps in `onChange`. Add the same guard in `supplyStore.updateSource` so no path can store an invalid value.
2. **Recovery helpers** in a new `src/store/persistRecovery.ts`: `backupRaw(key, raw)` saves the raw blob under `<key>/backup` before a fallback (through `safeStorage`), and `parsePerField(schema, raw, defaults)` repairs per field with Zod `.catch`.
3. Apply them:
   - `priorityStore`: repair weights, options and scores separately.
   - `supplyStore` and `demandStore` merge: validate per scenario, and repair a bad **source** from the preset's source instead of replacing the whole scenario.
   - `projectsStore`, `compareStore`: repair per field and keep a backup.
4. Show one notification when a stored value was repaired ("saved data was invalid and was repaired; a backup was kept"). The string goes in `he.ts`.

**Tests** (store test files).
- Persisted state with one bad field keeps the other fields.
- A source with `efficiency: 0` repairs only that source.
- The backup key is written.
- `updateSource` rejects or clamps 0 for `operatingLife` and `efficiency`.

---

## 6. Phase B — Major

### WP-5 · Deploy identity and action pinning (M4) — S

**Problem.** `deploy-cloud-run.yml:23` grants `id-token: write` workflow-wide, and the Workload Identity Federation condition (`deploy/cloud-run/SETUP.md:58`) checks only `assertion.repository`, so any branch can mint the deployer identity (roles `run.admin`, `artifactregistry.admin`, `storage.admin`). All actions are pinned by tag.

**Steps.**
1. SETUP.md and the live provider: attribute condition `assertion.repository=='shahardo/EnergyFollowupDashboard' && assertion.ref=='refs/heads/main'`. (The live change is a manual `gcloud` step for the repo owner; the plan lists the command.)
2. Move `id-token: write` from the workflow to the deploy job only.
3. Narrow the service account's roles to what the deploy needs (document the minimal set in SETUP.md).
4. Pin by commit SHA (with the version in a comment): `google-github-actions/auth`, `setup-gcloud`, then the rest of the actions in `ci.yml` and `deploy-cloud-run.yml`.

**Verification.** A deploy from `main` still works; a workflow on another branch cannot authenticate (checked once by hand).

### WP-6 · Stop leaking internals through run errors (M6) — S

**Problem.** `runner.py:63` stores `type(e).__name__ + traceback` as the run's `error`, and `_view` / `list_runs` return it to unauthenticated readers (server paths, library internals).

**Steps.**
1. `error` holds a short message (exception class + message, at most 200 characters).
2. The traceback goes to the run log only, with absolute paths redacted (D2).
3. `/docs` and `/openapi.json` stay as is (see WP-18.7).

**Tests.** A failing solve returns a short `error` without a traceback; the log still contains the stack.

### WP-7 · No locks held across network I/O (M1) — M

**Problem.** `runner.py:164-172` calls `_finish` and then `on_finish` (`sync.flush()`, a GCS upload) under `self._lock`, so `submit`, `cancel` and every `GET /runs/{id}` block. `store.py:129-142` (`HubSync.flush`) holds its lock across uploads, which also blocks `mark_deleted` in request handlers.

**Steps.**
1. Runner: under the lock only collect the finished runs and update `_active`; call `_finish` and `on_finish` after releasing the lock.
2. `HubSync.flush`: snapshot the changed files and the deleted set under the lock, release it, upload, then re-take it to record what succeeded (keep failures queued).
3. Keep the "sync right after a run and on shutdown" behavior.

**Tests.** With a fake sync whose `flush` blocks on an event, `submit` and `queue_position` still return; a failed upload stays queued for the next push.

### WP-8 · Bound state growth and polling cost (M2, M3) — M

**Problem.**
- M2: no queue limit (`runner.submit` `:98`); runs, results, params and logs are kept forever on tmpfs, which counts against the 2 Gi limit; `list_runs` (`store.py:287`) parses every run JSON, including its full `request`, on every GET.
- M3: `store.py:299-304` (`log_tail`) does `read_text().splitlines()[-n:]` on an open, polled route.

**Steps.**
1. Queue cap (D3: 20 queued runs): `submit` returns 429 beyond it.
2. Retention (D3): after each finished run, prune the oldest runs beyond 200, except named runs younger than 30 days; delete the files, `mark_deleted` for the bucket.
3. `list_runs`: sort by file mtime (stat only), parse only the newest `limit` files, and cache the summary fields (id, status, name, times) in a small `runs/index.json` kept in sync on every write. If the index is missing or stale, rebuild it.
4. `log_tail`: seek from the end and read at most 64 KB.
5. Add `max_length` or size limits on request bodies for scenarios and runs (covers the "no body size limit" nit).

**Tests.** Queue cap returns 429; pruning keeps named recent runs; `log_tail` on a 50 MB log reads only the tail and returns the last N lines; `list_runs` does not open files beyond the limit.

### WP-9 · React error boundary (M7) — S

**Problem.** No `ErrorBoundary` exists in `src/`; a render-time throw blanks the app, and the likeliest cause is an unvalidated API payload in `OptimizePage`.

**Steps.** Add `components/layout/ErrorBoundary.tsx` (class component) with a Hebrew message from `he.ts`, a "reload" button and a "reset this tab's saved data" option. Wrap `<Routes>` in `App.tsx:93`; additionally wrap `OptimizePage`'s result charts so one bad run does not remove the rest of the page. Log the error with `console.error` (the only `console` use, in the boundary).

**Tests.** Render a child that throws and assert the fallback shows (React Testing Library is not in the repo, so use `react-dom/server`'s `renderToString` on the boundary's `getDerivedStateFromError` path, or add the small dev dependency, noted in the PR).

### WP-10 · OptimizePage polling races and leaks (M8) — M

**Problem.** `pages/OptimizePage.tsx`: the poll effect (`:124-138`) has no cancel flag or `AbortController`, so a slow `getRun(oldId)` can overwrite the run the user just picked; `show()` (`:107-110`) and the Select `onChange` (`:427`) have no stale-response guard; the interval callback has no in-flight guard; the `submit()` watch interval (`:145-160`) keeps polling for up to 35 minutes after unmount.

**Steps.**
1. Extract `useRunPolling(runId)` into `src/pages/optimize/useRunPolling.ts` (this is the first slice of WP-15): one `AbortController` per request in a ref, aborted on run change and unmount; a request-id counter so only the latest response is applied; an in-flight flag so a slow request skips the next tick.
2. `api/client.ts`: let `request()` accept an `AbortSignal` and treat `AbortError` as a no-op.
3. `submit()`: keep the watch interval id and controller in refs and clear them in the effect cleanup.
4. `show()` and the Select use the same request-id guard.

**Tests.** A pure helper (`latestOnly`) with a unit test for out-of-order resolution; manual check in the browser by throttling the network and switching runs quickly.

### WP-11 · Validate data that comes from the server (M9) — M

**Problem.** `api/client.ts:195` returns `body as T`. `AutoFillPanel.tsx:60,79` feeds the server's scenario straight into the persisted store (a bad one triggers WP-4's reset on reload), and `OptimizePage` uses `RunResult` and `RunParameters` unvalidated (`result.capacity.map…`).

**Steps.**
1. Add Zod schemas for `RunResult`, `RunParameters`, `RunSummary` and `HealthInfo` in `src/schema/` (or `src/api/schemas.ts`); parse in the client with `safeParse` and throw a typed `ApiError` on a mismatch.
2. `AutoFillPanel`: `SupplyScenarioSchema.safeParse` the server's result before `applyAutoFill`; on failure fall back to the browser computation (already the behavior for network errors).
3. Keep the hand-written types as `z.infer` of these schemas (convention: types come from Zod).

**Tests.** A malformed `autoAdjust` response is rejected and the browser fallback is used; a `RunResult` with missing arrays is rejected with a clear error.

### WP-12 · Gas filler with zero credit or zero capacity factor (M13) — M

**Problem.** `model/scenarioPlan.ts:91-92` and `backend/energy_model/plan.py:313-316` floor capacity factor and credit at 1e-6, but the schema allows 0 (`schema/index.ts:216-217`). A gas source with credit 0 and a 5 GW peak gap yields about 5 million GW with no warning.

**Steps.**
1. In `fillGas` / `refillGas` (both engines): skip the peak term when the credit is ≤ 0 and the energy term when the capacity factor is ≤ 0; if gas cannot cover a need for that reason, return the years as a **shortfall** (the existing `shortfall` path), never an inflated capacity.
2. Add tests in TS and Python (edge: credit 0, CF 0, both, normal).
3. `npm run goldens` should produce **no diff** (presets use non-zero values); if there is a diff, stop and investigate.

### WP-13 · Reproducible installs (M5) — M

**Problem.** Python has no lockfile; `fastapi`, `uvicorn`, `numpy`, `pyyaml`, `google-cloud-storage` are unpinned and the Dockerfile installs from `pyproject.toml` (the `opentelemetry-api<1.46` pin shows this already broke once). Base images float (`node:22-slim`, `python:3.12-slim`). `vite-node` is used by four npm scripts (`package.json:13-16`) but is not declared.

**Steps.**
1. D4: generate `backend/constraints.txt` (pip-compile, hashes optional) for Python 3.12; the Dockerfile and the CI python job use `-c constraints.txt`. Document the regeneration command in the README and CLAUDE.md.
2. Pin the base images by digest (with the tag in a comment).
3. Add `vite-node` to `devDependencies` at the version vitest resolves; add `engines.node`.
4. Check whether `numpy`, `pandas`, `highspy` are imported directly (grep); if not, keep `highspy` (pinned on purpose) and comment why `numpy`/`pandas` stay (or drop them if tz-osemosys already pins them).

**Verification.** `docker build` from a clean cache gives the same package versions twice; CI is green.

### WP-14 · Frontend performance quick wins (M10, M11) — S

**Problem.**
- M10: `store/safeStorage.ts:29` writes synchronously on every store change (about 160 KB supply + 140 KB demand per slider tick).
- M11: `components/plan/SupplyChartFree.tsx:50,73` and `FuelRows.tsx:41-42` call `planParamsOf(scenario)` every render, which returns a fresh object, so the memos downstream recompute and ECharts gets new arrays.

**Steps.**
1. `safeStorage`: debounce `setItem` per key with a 200 ms trailing write, and flush on `visibilitychange` / `pagehide` so nothing is lost on close.
2. `useMemo(() => planParamsOf(scenario), [scenario])` in both components.

**Tests.** A unit test with fake timers: many `setItem` calls give one write and the last value; a flush on `pagehide` writes immediately.

### WP-15 · Split the large frontend files (M12) — L

**Problem.** `OptimizePage.tsx` (569 lines) mixes run lifecycle, about 10 derived-series memos, status text and JSX; `SupplyChartFree` and `SupplyChartLimited` build near-identical band and group structures; `GanttChart`'s `option` memo is about 345 lines (`:130-474`).

**Steps** (pure refactor, after WP-10, WP-11, WP-14; no behavior change; one PR per bullet).
1. `OptimizePage`: `useRunPolling` (from WP-10), `useOsemosysSeries(result, …)` (the series memos at `:175-307`: `endUseGroups`, `emissions`, `dashboardCo2`), `RunStatusBar` (`:318-337`).
2. `SupplyChartFree` / `SupplyChartLimited`: a shared `useSupplyBands` (band, fuel-band and group structure) in `components/plan/`; replace the repeated `(FUEL_KEYS as readonly string[]).includes(key)` with one helper.
3. `GanttChart`: split the option into `buildBackgroundSeries`, `buildTaskSeries`, `buildKpiSeries`, `buildTooltip` in `components/charts/gantt/`.
4. `ActionsModal` (393 lines): move `ServerCard` to its own file.

**Verification.** No snapshot or golden changes; manual check of the optimise, plan and tracking tabs; bundle size not larger.

### WP-16 · Retire the legacy `planParams` view (M14) — L

**Problem.** `model/rules.ts:88-152` converts rules to and from `ScenarioPlanParams` with heuristics (`:134`, `:144-145`); the fuel mix and the plan chart still read through the round trip (`carriers.ts:91`, `scenarioPlan.ts:181`); `planParamsFromRules` returns `undefined` unless all 8 rules exist, and `data/scenarioPlan.ts:70-71` then silently falls back to the preset's params. `ruleMatches` is test-only, and its Python twin and `apply_rule` are unused. This is "phase 3" of `docs/UNIFIED-SUPPLY-TAB-PLAN.md`.

**Steps** (both engines, one PR per step, goldens must not change except where stated).
1. Read the fuel mix straight from the two fuel sources' rules (`importClean`, `hydrogenImport`) in `fuelShares` and `planSupply`; stop calling `planParamsOf` in the chart path.
2. `setPlanParam` (fuel shares) writes the rule fields directly (no params round trip); keep it undoable.
3. Delete `ruleMatches`, `apply_rule`, and the inverse mapping `planParamsFromRules`; keep `rulesFromPlanParams` only for `upgradeSupply` and the v1 migration.
4. Remove the `planParams` fallback and the legacy per-group view; update `docs/UNIFIED-SUPPLY-TAB-PLAN.md` (phase 3 done) and CLAUDE.md.
5. Decide the fate of the partial-rule fallback: a scenario without all rules gets the preset's rules explicitly in `upgradeSupply` (documented), not silently at read time.

**Tests.** Existing preset and goldens tests unchanged; add one test for a scenario with a partial rule set.

### WP-17 · Store coupling (M15) — M

**Problem.** `store/supplyStore.ts:312-314` subscribes to `demandStore` at import and `:143,146,294` assume demand has hydrated; `setScenario` (`:242`) calls `getState()` inside its own creator and re-enters through the subscription (`:254`); `scenario` duplicates `scenarios[demandPreset][active]` and stays in sync only through `patchActive`.

**Steps.**
1. Move the demand → supply sync into an explicit `src/store/linkStores.ts` called from `main.tsx` after both stores hydrate (not a side effect of importing `supplyStore`).
2. Use `get()` instead of `useSupplyStore.getState()` inside the creator; make `setScenario` write the demand preset through one action, with no re-entry (a guard flag, tested).
3. Derive `scenario` from `scenarios[demandPreset][active]` with a selector, or keep it and add a test asserting the invariant after every action (`patchActive`, `setScenario`, `reset`, `setDemandPreset`).
4. Fix the persist-version comments (`supplyStore.ts:263-265`) while there.

**Tests.** Invariant tests; importing `supplyStore` alone no longer registers a subscription.

---

## 7. Phase C — Minor

### WP-18 · Backend minors: API and store — M

1. `deps.py:52`: `hmac.compare_digest` raises `TypeError` for a non-ASCII token or header (a 500 instead of 401); compare `.encode()` bytes. *(Cheap; may ride along with WP-1.)*
2. `store.py:29,47`: `valid_id` uses `re.match` with `$`, so `"abc\n"` matches; use `fullmatch`.
3. `store.py:78`: GCS restore writes to `local_dir / blob.name` unchecked; skip names that are not `runs|scenarios/<valid id…>`.
4. `store.py:84-87`: upload also pushes `.tmp-*` and in-flight files and re-uploads everything each time; upload only `<id>.json`, `.result.json`, `.params.json`, `.log`, and only files changed since the last push (mtime + size).
5. `store.py:175-178`: `_write` leaves a `.tmp-*` file if `json.dump` raises, and writes are not fsynced; clean up in `finally`, fsync before replace. `json.dump` allows `NaN` (`store.py:177`, `runner.py:66`): use `allow_nan=False` and convert on write.
6. `scenarios.py:51-57`: `replace_scenario` checks then writes (can resurrect a concurrently deleted scenario) and PUT is last-writer-wins; add a per-id lock and an optional `If-Match` (ETag).
7. `/docs` and `/openapi.json` are exposed by default; disable them in production (`docs_url=None` when `K_SERVICE` is set) or leave them and note it. Settings parse env at import (`deps.py:26-30`, `main.py:97`) so a bad `RUN_TIME_LIMIT` crashes at import: parse and range-check in a `Settings.from_env()` with clear errors.
8. `migrate.py:107` (`migrate_supply_v1`) loads preset files from raw, unvalidated names; validate the names against `DEMAND_PRESETS` / `SUPPLY_PRESETS` and catch `(ValidationError, KeyError, TypeError, AttributeError, OSError, ValueError)` in `scenarios.py:40` so a bad upload is a 422, not a 500.
9. `schema.py:27` (`extra="ignore"`) silently drops unknown fields on save and its docstring contradicts itself (`:25`); fix the docstring and decide per model (forbid on request bodies of the compute routes, ignore on stored scenarios).
10. `main.py:39`: a failed restore is swallowed and the server starts empty; surface it in `/api/health` as `stateMirror: "restore_failed"`.
11. Config: `rule_capacity`-style overflows: `math.pow(1+growthRate, year-b)` (`plan.py:49`) with an unbounded float `growthRate` can raise `OverflowError` (500); bound `growthRate` in the schema (also E-item in WP-25) and catch `OverflowError` at the route level as 422. NaN / inf inputs: use `allow_inf_nan=False` on the request models.
12. `osemosys.py:128-139`: `GET /runs/{rid}/parameters` writes to disk on an open GET and a malformed stored request gives a 500 (`KeyError`); make it read-only when the file exists, compute without saving otherwise, and return 422/404 on a bad stored request.
13. Unknown sources and sectors are silently dropped in `build.py:~443` and `final_energy`; return warnings in the run request's response (and log them) so a run does not silently miss input.

### WP-19 · Backend minors: runner and solver — M

1. `runner.py:116,168`: timed-out and cancelled children get only `terminate()`; add a `kill()` fallback after the grace period and `join()` cancelled children.
2. `cancel` never calls `on_finish`, and a cancel that races a finished solve leaves `.result.tmp.json` behind with the run marked `cancelled`; sync after cancel and clean the temp file.
3. `Runner.stop` (`:88-96`) does not mark queued runs failed or join children (`fail_interrupted` covers it on the next start); mark them failed on stop.
4. `osemosys.py:86-88`: `submit` enqueues before `save_params`, so the solver can start before the params exist; save first. A request that passes validation but fails `parameters()` gives a 500 instead of 422 (`:85`).
5. `RUN_IN_REQUEST` blocks one thread per waiting submit (`osemosys.py:90-98`, polling every 0.5 s for up to 1860 s) in the 40-thread pool, so many waiting submits can starve `/api/health`; use an async wait (`await asyncio.sleep` / an event set by the runner) or cap concurrent waits and return the queued run beyond the cap. The wait deadline is measured from submit, not from run start: document that the client must handle a still-`queued` response.
6. `store.py:313-317` (`read_log`): the offset advances by `len(text.encode())` after decoding with `errors="ignore"`, so invalid bytes can make it lag or stall *(uncertain, reproduce with non-UTF-8 output)*; read bytes, decode with `errors="replace"`, advance by bytes read.
7. `runner.py:61`: an intentional `except … pass` (stderr write); add a comment. `store.py:97` (`NotFound`) is fine.
8. Shutdown: `HubSync.stop` (`store.py:154-159`) does a full upload on SIGTERM and Cloud Run gives about 10 s *(uncertain)*; measure with a realistic state size and, if needed, upload only changed files (WP-18.4 helps).
9. `fail_interrupted` uses `limit=10_000` (`store.py:330`) so older stuck runs are missed; iterate all files.
10. `GET /api/osemosys/model` rebuilds the model on every unauthenticated call (`osemosys.py:50`) and `read_json` for presets and `energySystem.json` is uncached (`data.py:29,58`, `lcoe.py:54`): cache with `functools.lru_cache` (returning deep copies where callers mutate) or memoise the build per (demand, supply) hash, and rate-limit the route.

### WP-20 · Backend cleanup — S

1. Delete `energy_model/schema_v1.py` (215 lines, imported by nothing; `CLAUDE.md:198` mentions it, update the text) or wire it into `migrate.py` if validation of v1 files is wanted. Default: delete.
2. Remove the unused parameter in `params._first_build(x, years)` (`params.py:46`); remove unused helpers `fuel.py:118,123` (`fuel_gas_volume`, `fuel_co2`), `plan.py:73` (`has_non_electric`), `units.py` (`to_gw`, `to_usd_per_tonne`, `from_usd_per_tonne`) after checking the goldens do not use them.
3. Duplicates: the "strip `request`" dict comprehension (`store.py:289`, `osemosys.py:67`); `_clean` defined twice with different meanings (`migrate.py:280`, `build.py:96`, rename one); `import json` inside functions (`runner.py:35,138`); `request.app.state.store` / `.runner` repeated: add `Depends` helpers; the "404 run not found" raised five times: one helper; `BASE_YEAR = 2025` in `data.py:18` and as the default in `build.py:59`.
4. Magic numbers to named constants: the runner loop's `0.5`, `timeout=5`, `10_000`, `5.7e9` (`data.py:72`), the `[:12]` id length; `VERSION = "0.1.0"` duplicated in `main.py:23` and `pyproject.toml`: read it from package metadata.
5. Comments: `main.py:85` says "everything else returns index.html" but there is no catch-all; `pyproject.toml:36` mentions vendored osemosys_israel files that no longer exist (remove the per-file comment); translate Hebrew comments and docstrings in touched files (D5).
6. Long functions to consider splitting (only if touched for another reason): `params.parameters` (113 lines), `autofill.auto_fill` (87), `solve.summarize` (80), `main.create_app` (69), `build._source_tech` (61).

### WP-21 · CI, Docker and repo hygiene — S

1. `.gcloudignore` and `.dockerignore` (keep them in step): add `.env*`, `.claude`, `.vscode`.
2. `deploy-cloud-run.yml`: `cancel-in-progress: true` can kill a deploy mid-flight, so set it to `false` for the deploy group; `${{ vars.STATE_BUCKET }}` is interpolated into the script: pass it through `env:`; the health step does not check `stateMirror`, so fail when `STATE_BUCKET` is set but the mirror is not active.
3. `ci.yml`: the Docker smoke loop never fails if `/api/health` stays down (the loop's exit status is the last `sleep`): fail explicitly after the retries; test Python 3.11 as well as 3.12 (`requires-python` allows both); `on: push` plus `pull_request` runs CI twice on same-repo PR branches: restrict `push` to `main`.
4. Dockerfile: consider `--proxy-headers` for uvicorn behind Cloud Run *(uncertain)*; the `HEALTHCHECK` is ignored on Cloud Run (keep for local use, comment).
5. `.gitignore`: add `.env*`, `.DS_Store`, `coverage/`, `.pytest_cache`, `.ruff_cache` at the root.
6. Add `.github/dependabot.yml` (npm, pip, github-actions, weekly) and a CodeQL workflow (JavaScript/TypeScript and Python).
7. Large or stray files: `docs/sketch.jpg` (2.3 MB; compress or move out of git if not needed), the two Hebrew-named sample scenarios in `docs/` that nothing references (delete or move to `docs/examples/` with a README line), `.vscode/EnergyFollowupDashboard.code-workspace` (keep or untrack).
8. `scripts/version.mjs:31`: the version counts commits whose subject starts with "Merge pull request" and falls back to `0.2.000` if `RELEASE_BASE` is unreachable, so squash or rebase merges break it silently: log a warning on the fallback and document the merge-style requirement in CLAUDE.md.

### WP-22 · Frontend correctness and error handling — M

1. `api/client.ts:193-194`: `JSON.parse` runs before the `res.ok` check, so an HTML 502 becomes a `SyntaxError` and `health()` (`:211-219`) takes the slow path; check `res.ok` first and parse inside try/catch, throwing `ApiError(status, statusText)`. `useScenarioActions.ts:73-74` shows the raw `e.message`; map `ApiError` to a Hebrew message.
2. `io/demandWorkbook.ts:415-417`: an empty Year cell becomes year 0 (`Number('')`); require `get(r, idx.year) !== ''` and report skipped rows in the import notification.
3. Swallowed errors: `useScenarioActions.ts:124-126` (any workbook error reported as "no sheet"), `demandWorkbookFile.ts:37-41` (all `parseDemandSheet` errors swallowed), `OptimizePage.tsx:105,109,120,133,146,341,345` and `RunLog.tsx:61-63` (retries forever at 1/s): keep the error, show it, back off (1 s → 10 s) and stop after N failures with a "reconnect" button. `store/safeStorage.ts:8-24` swallows quota errors: raise a one-time notification when persistence stops working.
4. `RunsManager.tsx:56-67`: Enter calls `blur()` which fires `onBlur`, so a second PATCH can go out; guard with an "in flight" ref and compare against the latest name.
5. Calendar dates are validated by regex only (`TrackingPage.tsx:27`, `schema/index.ts:312`) so `2025-13-45` passes and `parseDate` (`model/projects.ts:8`) overflows silently; validate with a real date check in the schema.
6. Empty-state indexing: `OptimizePage.tsx:453,458` (`years[years.length - 1]`), `PriorityPage.tsx:69-70`, `SupplyChartLimited.tsx:46` (`useLimitedSupply(true)!`): guard and show an empty state; `priority.ts:200` uses a non-deterministic `new Date().getFullYear()` fallback, replace with an explicit error or the scenario's base year.
7. `io/scenarioFiles.ts:127-140`: when a picker is cancelled in a browser that does not fire `cancel`, the promise never settles; add a focus-based fallback timeout.
8. Opening a file or dropping one (`useScenarioActions.ts` `open`/`openFile`, `App.tsx:53-60`) overwrites the active scenario with no undo or confirmation: show the existing Mantine confirm when the active scenario has unsaved edits, or keep one undo snapshot.
9. `RunLog` appends the log without bound and `displayLog` re-splits the whole text on every update (O(n²)): keep an array of lines (last 5,000) and append only the new chunk. `OptimizePage.tsx:124-138`: `setRun(next)` creates a new object each poll; skip the update when the status and log offset did not change.
10. `HISTORY_UNTIL` is derived in `pages/OptimizePage.tsx:54` from `energySystem.json` and also in `data/history.ts` *(uncertain whether equal)*: use the single export.

### WP-23 · Frontend security in depth and file handling — S

1. Tooltips: wrap `items[0]?.axisValueLabel` and `unit` (`StackedAreaChart.tsx:322,325`) and `plannedStart` / `plannedEnd` (`GanttChart.tsx:186`) in `escapeHtml` (safe today, defence in depth).
2. Token handling: the run token is in localStorage in plain text (`store/apiStore.ts:30`) and is sent with every request including GETs (`api/client.ts:188`): send it only on writes; reject a non-HTTPS `VITE_API_URL` unless it is `localhost`; add `autoComplete="off"` to both `PasswordInput`s (`OptimizePage.tsx:400-409`, `ActionsModal.tsx:148-156`).
3. File handling: no size limit before `file.text()` (`scenarioFiles.ts:121`), `file.arrayBuffer()` (`useScenarioActions.ts:123`) or ExcelJS `wb.xlsx.load` (`demandWorkbookFile.ts:30`): reject files over 25 MB with a Hebrew message; `safeFileStem` (`scenarioFiles.ts:29-30`) should also strip control characters and trailing dots and spaces, cap the length (100), and prefix Windows reserved names (`CON`, `NUL`, …).
4. The imported-workbook scenario is written with `store.setScenario({...scenario, name})` without schema validation (`useScenarioActions.ts` after the import); run it through `parseScenarioText` / the Zod schema like every other file load, and cap the name length.
5. The on-screen table from `parseCsv` shows the formula-protection `'` prefix: strip it for display only.

### WP-24 · Frontend cleanup, i18n and performance nits — M

1. **Duplicates:** the "run is active" check (`OptimizePage.tsx:68`, `RunsManager.tsx:12`, `RunLog.tsx:28`) → one `isRunActive`; the `fail` notification helper (`OptimizePage.tsx:102`, `RunsManager.tsx:35`, `useScenarioActions.ts:73`, `ChartCard.tsx:69`) → `utils/notify.ts`; the token `PasswordInput` (2×) → `TokenField`; `kpiYears` (`PlanPage.tsx:30`, `PriorityPage.tsx:71`, `OptimizePage.tsx:310`) → one helper; `PER_KW` (`SourceDetails.tsx:31`, `TechnologyTable.tsx:16`) and `J_PER_MWH` / `G_PER_KWH` (`SourceDetails.tsx:32-33`; `model/units.ts:28` already exports it) → import from `units.ts`.
2. **Unnecessary exports** (used only in their file): `API_BASE`, `ENERGY_MENU_HEIGHT`, `BUSY_LEAD_MS`, `BUSY_MIN_MS`, `CarbonPricePreview`, `carbonText`, `techLabel`, `categoryTotals`, `joulesPerUnit`, `carrierOfFuel`, `migratePlanParamsV1`, `isWorkbook`, `scoreFrom`, `PRIORITY_DEFAULTS`: drop `export` (check test imports first).
3. **Type hacks:** `as never` in `OptimizePage.tsx:182-184` (use a generic `<T extends {source: string; year: number}>`), `scenarioFiles.ts:100`, `priorityStore.ts:64`, `io/useScenarioActions.ts:~200`; `as unknown as` in `data/lcoeSystem.ts:5`, `data/endUse.ts:15`; `samples.get(k) as number` in `store/modelStore.ts:52`; the `void _old` lint workarounds (`modelStore.ts:38-39`, `demandWorkbook.ts:177-178,255`) → destructure with a lint-ignored rest helper (`omit`).
4. **Magic values:** `RunLog.tsx:59` `200_000` (server chunk size) → shared constant with the API client; `SourceDetails.tsx:28` `MAX_GW = 60`; colour literals `#868e96`, `#8d5524` (`OptimizePage.tsx:56,67,264`) → `palette.ts`; `TrackingPage.tsx:69` `?? 99`; `FINAL_USE = '_finalUse'` (`OptimizePage.tsx:61`) → shared with the server's key.
5. **i18n (D6):** user-visible Hebrew outside `src/i18n/he.ts`: error messages in `io/scenarioFiles.ts:91,103,110,116,148`; unit suffixes in `pages/PlanPage.tsx:69,76,82,93,103` (` TWh`, ` GW`, ` BCM`, ` km²`); CSV headers in `io/csvExport.ts:73-79,105-114,136-137,162` stay (file format), documented.
6. **Performance nits:** lazy-load the five pages with `React.lazy` in `App.tsx:11-15`; `useModeSupply` (`usePlanSeries.ts:110`) always computes `usePlanSupply()` even when only the limited result is used; `useSharedScale` (`charts/sharedScale.ts:46-49`) reports through an effect plus state (an extra render per chart); `PriorityPage.tsx:51-62` recomputes `idealSupply` on every slider change: debounce.
7. **Store notes:** module-level memo caches (`useSeries.ts:8-9`, `usePlanSeries.ts:15-17`, `useLcoe.ts:13-19`) are single-entry and correct; add a comment naming the "one caller per cache" assumption (and add `demand` to the `usePlanSeries.ts:98-99` key, see WP-25.9).

### WP-25 · Engine edge cases, both engines — M

All changes are made in `src/model/` and `backend/energy_model/` together; run `npm run goldens` and `npm run test:py` after.

1. `model/math.ts:23` `roundUpPower(0)` and negatives return `-0` (Python gives `0.0`): add `+ 0`.
2. `model/supply.ts:122` (and `:88`): `roundPower` to 0.01 GW distorts MW-scale sources (3/4/6 MW scaled ×4 gives 7 → 10 MW; below 5 MW rounds to 0): round only above a threshold, or use a finer step for small values; mirror in Python.
3. `model/supply.ts:75-92` `setAnchorSmooth` with an empty `visibleYears` rewrites every interior anchor to 0: return the points unchanged.
4. `model/demand.ts:21` `seriesAt([])` throws a `TypeError`: return 0 or throw a clear error; `schema/index.ts:30` says "sorted by year" but nothing enforces it: add the same sort refine the carbon path has (near `:287`).
5. Sector `growthRate` is unbounded (a rate below −1 flips the sign and `max(0, …)` hides it): `.min(-1)` in Zod and Pydantic.
6. Zero `loadFactor` / efficiency: `demand.ts:127`, `fuel.ts:74,78`, `lcoe.ts:109` give `Infinity` in TS, while Python raises `ZeroDivisionError` (`demand.py:111`), `OverflowError` (`round_up_power(inf)`) or uses `efficiency or 1` (`lcoe.py:78`). The schema forbids both (`gt(0)`), so this only bites unvalidated UI state; make both engines return the same defined result (a guarded value plus a flag), tested.
7. `model/priority.ts:200` `years[0] ?? new Date().getFullYear()` (see WP-22.6) and Python `IndexError` (`priority.py:352`) for empty demand: define the behavior (empty result) in both.
8. `model/math.ts:37-77` `pchip`: NaN in gives NaN out (guard non-finite points), and it recomputes all slopes per call (fine at current sizes, note only). `model/sliderRange.ts:16` `centeredRange(NaN)` returns NaN bounds: guard.
9. `store/usePlanSeries.ts:98-99`: the plan and limited caches are keyed only on `series.totals` and `supply`, but the values also depend on `demand` (non-electric growth, `horizonYear`, measures) and on `planParamsOf(supply)`; add `demand` to the key (correct today only because every demand change makes a new `totals`).
10. `scripts/import-demand-workbook.ts:102`: `readFileSync(path).buffer as ArrayBuffer` ignores the Buffer's `byteOffset` (safe for the 432 KB file, wrong for small pooled buffers): slice it. `:146`: a regex line replace in `catalog.json` silently does nothing if the line shape changes: assert that it matched.
11. Python data helpers return mutable shared dicts (`data.py:218-272`; `plan_params_of` hands out `plan_presets()[…]`, `plan.py:260`): return deep copies or freeze.

### WP-26 · Engine cleanup and layering — M

1. **Dead exports (TS):** `powerOf` (`units.ts:45`, unused, identical to `peakFromEnergy`), `sourceEnergy` (`supply.ts:34`, an alias of `energyOf`: replace its 3 uses and delete), the `years.ts:8` re-export, `RESIDUAL_KEYS` (`rules.ts:12`), `J_PER_GJ` (`units.ts:31`), `toMW` (`units.ts:57`), `seriesFor` (`useSeries.ts:12`) and `lcoeFor` (`useLcoe.ts:52`) (no importers); un-export internal-only `rateFactor`, `fillGreedy`, `startYearsFor`, `existingFleet` unless tests need them (then mark "exported for tests").
2. **Duplicate logic:** `FUEL_RULE_KEYS as readonly string[]` at `scenarioPlan.ts:33` while `isFuelRuleKey` exists (`rules.ts:7`); `PLAN_RULE_KEYS = POWER_RULE_KEYS` alias (`scenarioPlan.ts:11`); the smooth-ramp loop duplicated in `rules.ts:25-27` and `:34`; the magic `0.005 * W_PER_GW` duplicates `REPORT_EPS` (`autofill.ts:22`) at `priority.ts:214`; four or five hand-rolled "sum supply points by year" loops (`gap.ts`, `scenarioPlan.ts:~80`, `fuel.ts:101`, `demand.ts:153`, and `priority.ts:219-226`, which is `computeGap` again and quadratic) → one `sumByYear` helper in `model/supply.ts`; three near-identical linear interpolators with different edge rules (`supply.ts:15`, `demand.ts:21`, `lcoe.ts:77`) → one `lerpSeries` with explicit edge modes (and stop reusing capacity points with a `power` field to carry `k`, `autofill.ts:202`).
3. **Layering:** `lcoe.ts:10` imports `FIRM_CREDIT_MIN` from `autofill` (and `lcoe.py:16` duplicates the constant): move it to `model/constants.ts` and the Python twin to `energy_model/constants.py`. `model/goldens.ts:5-9` imports from `../data/*`, which breaks "model is pure": move it to `scripts/` or `src/test-support/`. `lcoe.ts:225-231`: a `let competitor` mutated inside `forEach` with an `as` cast: use a `reduce`.
4. **Hard-coded years:** `data/scenarioPlan.ts:42` `Math.max(2050, …)`, `plan.py:241`, `data.py:11,256` (`BASE_YEAR = 2025`, `5.7e9` fallback): derive from the scenario.
5. **Python dead code and stale names:** `fuel_ratios`, `compute_land_use`, `lcoe_table`, `mix_metrics` are used only by parity tests (keep, but comment "parity only"); stale docstrings (`plan.py:39` says `fuelsTWh/gasTWh`, `plan.py:118` `gw/firmGW`, `plan.py:313-398` use `gw`/`twh` for W and J values, `autofill.py:36,59` `_max_gw` / `addedGW`, `priority.py:286` says feasibility is "(0..100)" but it is a fraction) → rename and fix.
6. `scripts/fit-supply-presets.ts:4`: the header still mentions "solar 30% / 40%". `fit_presets.py:23-24` hard-codes the preset labels from `he.ts` and `savedAt` is hard-coded in both twins (covered by `fit_presets --check`, but can drift): read labels from one JSON in `src/data/`.

### WP-27 · Tests and coverage tooling — M

1. TS: add direct tests for `rules.ts` (`defaultRule`, `rateFactor`, `isFuelRuleKey`, `applyRules`, `ruleCurveOf`), `units.ts`, `years.ts`, `topUpEveryYear`, `existingFleet`, `subSectorEnergy`, and more `pchip` cases.
2. Edge-case tests in both engines for every fix in WP-12 and WP-25 (zero demand, CF 0, credit 0, empty arrays, NaN, unsorted series).
3. Python: direct unit tests for `autofill.py`, `priority.py`, `landuse.py`, `migrate.py`, `schema_v1.py` (if kept), `fit_presets.py` (beyond the CI `--check`): they are covered today only through goldens, `fit_presets --check` and one API test with two fixtures.
4. Add coverage tooling without changing the pass/fail rules: vitest `--coverage` (v8) and `pytest-cov`, uploaded as a CI artifact; set a floor only after seeing the baseline.
5. Backend API tests for every new behavior in WP-1, WP-3, WP-6 to WP-8, WP-18 and WP-19.
6. Optional, from the existing "Not yet built" list: one Playwright test of the save → open → same results flow (Chromium and Playwright are available in the environment).

### WP-28 · Docs drift, comment language, config strictness — M

1. **CLAUDE.md drift:**
   - Remove the claim that `sourceMtoe` / `PRIMARY_EFFICIENCY` "remain" in `fuel.ts` (`:91`, `:359-366`); they no longer exist.
   - Rename stale function names (`sectorTWh` → `sectorEnergy`, `sourceBcm` / `sourceMtCo2` → `sourceGasVolume` / `sourceCo2`).
   - Fix the TWh-era formulas around `:359`, and add `kpis.ts` and `goldens.ts` (or its new location) to the model tree.
   - Mention `docs/AUDIT-REMEDIATION-PLAN.md`, `backend/constraints.txt` (WP-13) and the retention settings (WP-8).
   - Per D7, do not restructure the file.
2. **Comment language (D5):** translate Hebrew comments and JSDoc to English in the files the audit named (`schema/index.ts` 82 lines, `schema/v1.ts` 67, `api/client.ts` 37, `StackedAreaChart.tsx` 34, `GanttChart.tsx` 33, `supplyStore.ts` 26, `PyramidCard.tsx` 25, `scenarioFiles.ts` 24, then the other stores, `OptimizePage.tsx`, `App.tsx`, `main.tsx`, and the mixed Hebrew/English comments in `client.ts`, `supplyStore.ts`, `OptimizePage.tsx`). UI strings stay Hebrew. Mechanical, in a PR that changes comments only (verify with `git diff -w` and that the build output is unchanged).
3. **Config strictness (do last, may need follow-up fixes):** add `scripts` to the `include` of `tsconfig.json` (they currently type-check only by hand), turn on `noUncheckedIndexedAccess` and fix what it finds (the `series[0]` and `byYear.get(…)!` patterns), lint the `.mjs` / `.cjs` files, add an `npm run typecheck` script (`tsc -b --noEmit`), bump the outdated dev dependencies in small groups (vite 6.2.0 → current, vitest, eslint, zod 3.24 → latest 3.x; `npm audit` first).
4. Update `docs/UNIFIED-SUPPLY-TAB-PLAN.md` status once WP-16 lands, and mark this plan's status block (below) as each work package merges.

---

## 8. Coverage index (every audit finding → work package)

| Finding | WP | Finding | WP |
|---|---|---|---|
| C1 compute DoS, unbounded years | WP-1 | M9 server data not validated | WP-11 |
| C2 auth fails open | WP-1 | M10 persist writes not debounced | WP-14 |
| C3 runner thread dies | WP-2 | M11 `planParamsOf` memo | WP-14 |
| C4 corrupt JSON crash loop | WP-3 | M12 bloat and duplication | WP-15 |
| C5 silent loss of edits | WP-4 | M13 gas filler | WP-12 |
| M1 locks across I/O | WP-7 | M14 legacy `planParams` | WP-16 |
| M2 no retention / queue cap | WP-8 | M15 store coupling | WP-17 |
| M3 `log_tail` full read | WP-8 | Backend minors | WP-18, 19, 20 |
| M4 deploy identity, tag pins | WP-5 | CI / Docker / repo hygiene minors | WP-21 |
| M5 non-reproducible installs | WP-13 | Frontend minors | WP-22, 23, 24 |
| M6 error details leak | WP-6 | Engine minors, dead code, layering | WP-25, 26 |
| M7 no error boundary | WP-9 | Test gaps, coverage | WP-27 |
| M8 polling races, leaked interval | WP-10 | Docs drift, Hebrew comments, config strictness | WP-28 |

Audit items judged **OK, no work needed**: no hardcoded secrets or URLs, no `innerHTML` / `dangerouslySetInnerHTML`, CSV formula injection handled, no path traversal through run or scenario ids, no pickle / `yaml.load` / `eval` / shell injection, CORS without a credentialed wildcard, non-root Docker user, `permissions:` blocks present, no `pull_request_target`, engines do not mutate their inputs, effect cleanups correct, memo caches single-entry (no leak).

## 9. Status tracker (update as each package merges)

- [x] WP-1 · [x] WP-2 · [x] WP-3 · [x] WP-4  (Phase A, critical; a `SourceRule.start` may be 0 for `residual` rules, so it is bounded 0..2100 while every other year is 2000..2100)
- [x] WP-5 (the live provider change and the narrowed roles are manual steps in SETUP.md; `roles/run.admin` stays, see there) · [x] WP-6 · [x] WP-7 · [x] WP-8 (named runs younger than 30 days survive the cap, per step 2; the summary cache is in memory, not a `runs/index.json`) · [x] WP-9 · [x] WP-10 · [x] WP-11 · [x] WP-12 · [x] WP-13 (constraints.txt from `uv pip compile`, base images by digest; a real `docker build` is checked by CI only) · [x] WP-14 (the planParamsOf memo goes away entirely in WP-16) · [x] WP-15 (four commits; the Gantt and the optimise, plan and limited tabs render pixel-identical before and after; bundle +0.5 kB, not smaller) · [x] WP-16 (goldens regenerate with a relative diff of 6.5e-14 only, so the committed files stay; planParams stays in the schema to open old files) · [x] WP-17 (invariant `scenario === scenarios[demandPreset][active]` is tested, not derived; `setDemandPreset` is a real no-op, so setScenario notifies once)  (Phase B, major)
- [x] WP-18 (`stateRestore` is a separate field, since `stateMirror` stays a boolean the client already parses; warnings are stored on the run) · [x] WP-19 (the model-info response is cached; the rate limit is skipped since the cached route is cheap; preset file reads are not cached, a deep copy costs about what a parse does) · [x] WP-20 (the two `_clean` helpers are different, so renamed `_drop_none` / `_without_comments`; long-function splits left alone; Hebrew comments translated in `api/`) · [x] WP-21 (`--proxy-headers` skipped, the app reads no client IPs; the CodeQL workflow is left out, since its action SHAs could not be looked up from this session; Python 3.11 has its own `constraints-3.11.txt`, and the suite passes on 3.11 locally; sketch and sample files moved to `docs/examples/`) · [x] WP-22 (the Enter + blur double PATCH does not exist in the current RunsManager, since names are staged and written only by Save, so the guard went on `commit`; `sameRun` compares every field, so a running poll still re-renders as its `seconds` change; `HISTORY_UNTIL` was the same value, now one import) · [x] WP-23 (only one `PasswordInput` is left, in the server card; the chart tooltip's two escapes are one-line changes without a test, the Gantt tooltip has one; a refused `VITE_API_URL` runs the app without a server) · [x] WP-24 (`TokenField` not needed: only one token field is left; the plan tab stays in the main bundle as the landing page and the other four tabs are lazy, main bundle 667.6 → 592.8 kB; `useSharedScale` is left as is, since its effect already skips an unchanged report, so it renders once more only when a chart's maximum changes; `MAX_GW` was already one named constant; `usePlanSeries`'s keys now include `demand`) · [x] WP-25 (a zero load factor gives a peak of 0 and a zero efficiency gives no primary energy / gas volume / LCOE in both engines, instead of `Infinity` in TS and an exception in Python; the MW-scale rounding fix is a separate `roundEditedPower` used only by the slider and anchor rows, since changing `roundPower` itself would move the rule curves in the goldens; `growthRate` bounds (item 5) and the `demand` key of the plan caches (item 9) were already done; `centeredRange` / `pchip` guard non-finite input; the data helpers return copies, `catalog()` and `plan_presets()` over a private cached parse; regenerating the goldens changed only the last digit of some LCOE values (below 1e-13 relative, Node version noise), so they were left as committed) · [x] WP-26 (`seriesFor`, `lcoeFor`, `rateFactor` and `existingFleet` stay exported because tests import them, and say so; the hard-coded 2025 / 2050 are now the named `PLAN_BASE_YEAR` / `PLAN_HORIZON_YEAR` rather than derived, since a supply scenario has no base year or horizon of its own and the rules were authored for that window; the two interpolators with different edge rules became one `lerpSeries` with a `before` mode, and it is exact at a point, which moved nothing in the presets, `fit_presets --check` or the goldens; the preset names and `savedAt` of the fit are one JSON read by both fit scripts and `he.ts`; goldens moved to `src/test-support/`) · [x] WP-27 (the API tests for WP-1, 3, 6–8, 18 and 19 already exist, each package added its own, so none were added; `schema_v1.py` does not exist; coverage is reported in the CI log, not uploaded as an artifact, since the SHA of `actions/upload-artifact` could not be looked up from this session; no coverage floor, the baseline is in CLAUDE.md; the optional Playwright save → open test was skipped: CI has no browser, and the flow was checked by hand with a mocked API in earlier packages; new direct tests: `rules`, `units`/`yearRange`, `ruleCurveOf` / `applyRules` / `existingFleet` / `topUpEveryYear`, sub-sectors, `pchip`, `lerpSeries` / `sumByYear`, and in Python autofill, priority, land use, v1 migration and `fit_presets`) · [x] WP-28 (CLAUDE.md names that no longer exist are fixed and `kpis.ts` is in the model tree; `docs/UNIFIED-SUPPLY-TAB-PLAN.md` already said phase 3 was done by WP-16; the Hebrew comments in `src/`, `scripts/`, `backend/` and `vite.config.ts` are English, checked by a byte-identical production bundle before and after; lines that quote a Hebrew UI name inside an English comment, `he.ts` and the Zod `.describe` texts were left as they are; `scripts/` is in the typecheck and there is an `npm run typecheck`; `noUncheckedIndexedAccess` is on: 440 errors, fixed with `!` where the index is in range (type-only, so the bundle did not change) and with `?? null` at two table cells, so the flag now stops new unchecked accesses but the existing ones were not individually audited; `.mjs` / `.cjs` are linted; dependency bumps inside their ranges, each followed by lint, tests and build: vitest / vite-node / coverage-v8 3.2, vite 6.4, eslint 9.39, typescript-eslint 8.75, typescript 5.9, zod 3.25, react-router-dom 6.30.6, zustand 5.1; `npm audit` went from 32 to 20 findings; the 20 left need major versions (vitest 4+, zod 4, echarts 6, react-router 7) or, for `exceljs`, an older release, and were not forced; echarts-for-react 3.1.0 was tried and reverted, since its types clash with echarts 5.6 and tsc fails)
- [x] Dependency majors (follow-up after the merge of the audit PR): typescript 6.0 (7 is outside typescript-eslint's peer range), eslint 10 (react-hooks 7 with the two classic rules only: its React Compiler rules flag the deliberate module-level memo caches), vite 8 (`rollupOptions.manualChunks` became `rolldownOptions.output.codeSplitting.groups`), vitest 5, echarts 6, react-router 7, zod 4 (schema export through `z.toJSONSchema`, `zod-to-json-schema` removed), React 19, Mantine 9 (`Collapse in` → `expanded`, `Grid gutter` → `gap`). `npm audit` 20 → 8, all through `exceljs`.
