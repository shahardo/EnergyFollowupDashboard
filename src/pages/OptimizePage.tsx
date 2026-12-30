import { kpiYears } from '../model/kpis';
import { toMt, toPct } from '../model/units';
import {
  Alert,
  Box,
  Button,
  Center,
  Group,
  Input,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError, isAbortError, RUN_NAME_MAX, type Run, type RunMode, type RunResult } from '../api/client';
import { notifyError } from '../utils/notify';
import { isDemoActive, useApiStore } from '../store/apiStore';
import { latestOnly } from './optimize/latestOnly';
import { cleanFuelShare, cumulativeCost, cumulativeGasBcm, importedShare, yearCost } from './optimize/runKpis';
import { describeRun, isRunActive as active, runLabel, statusText } from './optimize/runText';
import { useOsemosysSeries } from './optimize/useOsemosysSeries';
import { sameRun, useRunPolling } from './optimize/useRunPolling';
import { ChartCard } from '../components/charts/ChartCard';
import { ImpliedPrice } from '../components/optimize/ImpliedPrice';
import { ModelAssumptions } from '../components/optimize/ModelAssumptions';
import { RunPanel } from '../components/optimize/RunPanel';
import { CARRIER_KEY } from '../components/optimize/resultTables';
import { RunsManager } from '../components/optimize/RunsManager';
import { EnergyUnitSelect } from '../components/charts/EnergyUnitSelect';
import type { ChartHandle } from '../components/charts/echartsCore';
import { demandPresetColors, NEUTRAL_GRAY, supplyPresetColors } from '../components/charts/palette';
import { ScenarioSelect } from '../components/plan/ScenarioSelect';
import { DEMAND_PRESETS, SUPPLY_PRESETS } from '../data/baseline';
import { GroupToggles } from '../components/charts/GroupToggles';
import { StackedAreaChart } from '../components/charts/StackedAreaChart';
import { ErrorBoundary } from '../components/layout/ErrorBoundary';
import { KpiCard } from '../components/layout/KpiCard';
import { he } from '../i18n/he';
import { toCsv } from '../io/csvExport';
import { useDemandStore } from '../store/demandStore';
import { overridesForRun, useModelStore } from '../store/modelStore';
import { HISTORY_UNTIL } from '../data/history';
import { useSupplyStore } from '../store/supplyStore';
import { useUiStore } from '../store/uiStore';
import { fmt, fmtPct } from '../utils/format';

/** The scenario's own generation line on the generation chart (gray, next to the blue demand line). */
const SCENARIO_LINE_COLOR = NEUTRAL_GRAY;

/** How often a run that has not ended is checked (milliseconds). */
const POLL_MS = 3000;
/** How often a submission that waits for its run looks for the run in the list (so it shows within a second). */
const WATCH_MS = 1000;
/**
 * The optimisation tab: sends the active demand and supply to an OSeMOSYS run on the server, follows the run, and shows the result
 * (power and generation by source, cost, emissions) against the active scenario. Shown only when the server is available, or in the
 * debugging demo mode (`apiStore.demo`: sample runs from `api/demo.ts`, with a banner).
 */
export function OptimizePage() {
  const demand = useDemandStore((s) => s.scenario);
  const supply = useSupplyStore((s) => s.scenario);
  const demandPreset = useDemandStore((s) => s.active);
  const selectDemand = useDemandStore((s) => s.select);
  const supplyPreset = useSupplyStore((s) => s.active);
  const selectSupply = useSupplyStore((s) => s.select);
  const targetYear = useUiStore((s) => s.targetYear);
  const overrides = useModelStore((s) => s.overrides);
  const demoMode = useApiStore(isDemoActive);
  const [mode, setMode] = useState<RunMode>('follow');
  const [runs, setRuns] = useState<Run[]>([]);
  const [run, setRun] = useState<Run | null>(null);
  const [result, setResult] = useState<RunResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [runName, setRunName] = useState('');
  /** Whether the solver output is open: opened when a run starts, collapsed when it ends successfully. */
  const [logOpen, setLogOpen] = useState(false);
  const [managing, setManaging] = useState(false);
  const capRef = useRef<ChartHandle>(null);
  const prodRef = useRef<ChartHandle>(null);
  const endUseRef = useRef<ChartHandle>(null);
  const emissionsRef = useRef<ChartHandle>(null);
  const t = he.optimize;

  const fail = (e: unknown) => {
    if (isAbortError(e)) return; // a request a newer one replaced, or the page closing: nothing to tell the user
    notifyError(e, { prefix: e instanceof ApiError && e.status === 401 ? undefined : he.server.error });
  };

  const refreshRuns = useCallback(() => api.listRuns().then(setRuns).catch(() => undefined), []);

  // "Which run is on display" is one chain of requests: the newest one wins, an older response is dropped.
  const [display] = useState(() => latestOnly());
  useEffect(() => () => display.cancel(), [display]);

  const show = useCallback(
    async (r: Run) => {
      const req = display.begin();
      setRun(r);
      // Open while the run is active, and for a failed one (its output says why); a successful run collapses it.
      setLogOpen(active(r) || r.status === 'failed');
      setResult(null);
      if (r.status !== 'done') return;
      const loaded = await api.getResult(r.id, { signal: req.signal }).catch((e: unknown) => {
        // A result that does not match the schema is reported (not drawn); a missing one (404) just shows "no result".
        if (e instanceof ApiError && e.status !== 404) {
          notifyError(e, { prefix: he.server.error });
        }
        return null;
      });
      if (req.isLatest()) setResult(loaded);
    },
    [display],
  );

  /** Fetches a run and shows it (a newer pick, poll result or unmount drops this one). */
  const openRun = useCallback(
    async (id: string) => {
      const req = display.begin();
      const r = await api.getRun(id, { signal: req.signal });
      if (req.isLatest()) await show(r);
    },
    [display, show],
  );

  // On load: the previous runs, and the latest of them is shown.
  useEffect(() => {
    api
      .listRuns()
      .then((list) => {
        setRuns(list);
        if (list[0]) return openRun(list[0].id);
      })
      .catch(() => undefined);
  }, [openRun]);

  // Following a run that has not ended (one request at a time, cancelled when the run changes or the page closes).
  const polling = useRunPolling(
    run?.id ?? null,
    active(run),
    (next) => setRun((prev) => (sameRun(prev, next) ? prev : next)),
    (next) => {
      void show(next);
      refreshRuns();
    },
    POLL_MS,
  );

  // The submit watch (below) and the request itself end with the page: no 35-minute poll after unmount.
  const watchTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const submitCtrl = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      if (watchTimer.current) clearInterval(watchTimer.current);
      submitCtrl.current?.abort();
    },
    [],
  );

  const submit = async () => {
    setBusy(true);
    setResult(null);
    setLogOpen(true);
    // A server that waits until the run ends (RUN_IN_REQUEST, Cloud Run) answers only at the end: meanwhile the active run is shown from the list,
    // so the status, log and cancel work then too
    const ctrl = new AbortController();
    submitCtrl.current = ctrl;
    let looking = false; // a slow list request makes the next tick skip
    const watch = setInterval(async () => {
      if (looking) return;
      looking = true;
      try {
        const list = await api.listRuns(undefined, { signal: ctrl.signal }).catch(() => null);
        const current = list?.find(active);
        if (current && !ctrl.signal.aborted) {
          setRun((prev) => (prev?.id === current.id && active(prev) ? prev : current));
        }
      } finally {
        looking = false;
      }
    }, WATCH_MS);
    watchTimer.current = watch;
    try {
      const r = await api.submitRun(
        { demand, supply, runMode: mode, system: overridesForRun(overrides), name: runName.trim() || undefined },
        { signal: ctrl.signal },
      );
      if (ctrl.signal.aborted) return;
      if (active(r)) setRun(r);
      else await show(r);
      refreshRuns();
    } catch (e) {
      fail(e);
    } finally {
      clearInterval(watch);
      watchTimer.current = null;
      if (!ctrl.signal.aborted) setBusy(false);
    }
  };

  const cancel = async () => {
    if (!run) return;
    try {
      await api.cancelRun(run.id);
      await openRun(run.id);
      refreshRuns();
    } catch (e) {
      fail(e);
    }
  };

  const {
    years,
    capacity,
    production,
    endUse,
    endUseGroups,
    emissions,
    productionGroups,
    capacityGroups,
    emissionsGroups,
    productionBands,
    capacityBands,
    emissionsBands,
    emissionsTarget,
    endUseBands,
    dashboard,
    dashboardElec,
    dashboardFinal,
    dashboardCo2,
    energyInfo,
  } = useOsemosysSeries(result);

  /** The results panel's series: the same ones the charts draw (the emissions of an old run are its one total band; final energy is a row per carrier, in the page's energy unit). */
  const resultTables = useMemo(() => {
    if (!result) return null;
    const finalEnergy = endUse.map((e) => ({ key: `${CARRIER_KEY}${e.name}`, name: e.name, values: e.values }));
    return { years, series: { capacity, production, emissions, finalEnergy }, energyUnit: energyInfo.unit };
  }, [result, years, capacity, production, emissions, endUse, energyInfo.unit]);

  /** A CSV table of the series: a row per year, a column per source. */
  const tableCsv = (rows: { name: string; values: number[] }[]) =>
    toCsv([[he.supply.year, ...rows.map((s) => s.name)], ...years.map((y, i) => [y, ...rows.map((s) => s.values[i]!)])]);

  // ── The metrics ──
  const shownYears = kpiYears(targetYear, demand.horizonYear, years);
  const renewable = new Set(supply.sources.filter((s) => s.renewable).map((s) => s.key));
  const renewableShare = (y: number) => {
    const rows = result?.production.filter((p) => p.year === y) ?? [];
    const total = rows.reduce((a, p) => a + p.electricity, 0);
    return total > 0 ? toPct(rows.filter((p) => renewable.has(p.source)).reduce((a, p) => a + p.electricity, 0) / total) : 0;
  };

  // After the manager deleted or renamed runs: refresh the list; if the run on display was deleted, show the newest
  const runsChanged = async (deleted: string[]) => {
    const list = await api.listRuns().catch(() => null);
    if (!list) return;
    setRuns(list);
    if (run && deleted.includes(run.id)) {
      if (list[0]) await openRun(list[0].id).catch(() => undefined);
      else {
        setRun(null);
        setResult(null);
      }
    } else if (run) {
      const fresh = list.find((r) => r.id === run.id);
      if (fresh && fresh.name !== run.name) setRun({ ...run, name: fresh.name });
    }
  };

  return (
    <Stack gap="md">
      {demoMode && (
        <Alert color="yellow" variant="light" py="xs">
          {t.demoBanner}
        </Alert>
      )}
      <Paper withBorder p="md" radius="md">
        <Title order={2} fz="lg" mb={4}>
          {t.title}
        </Title>
        <Text size="sm" c="dimmed" mb="sm">
          {t.intro}
        </Text>
        <Box mb="sm">
          <ModelAssumptions />
        </Box>
        <Group align="flex-end" gap="md" wrap="wrap">
          {/* The same preset menus as the plan tabs' chart cards (shared stores, so they stay in sync). */}
          <Input.Wrapper label={he.plan.demandScenario} size="xs">
            <ScenarioSelect
              id="optimize-demand-scenario"
              ariaLabel={he.plan.demandScenario}
              value={demandPreset}
              presets={DEMAND_PRESETS}
              labels={he.plan.demandPresets}
              colors={demandPresetColors}
              onChange={selectDemand}
            />
          </Input.Wrapper>
          <Input.Wrapper label={he.plan.supplyScenario} size="xs">
            <ScenarioSelect
              id="optimize-supply-scenario"
              ariaLabel={he.plan.supplyScenario}
              value={supplyPreset}
              presets={SUPPLY_PRESETS}
              labels={he.plan.supplyPresets}
              colors={supplyPresetColors}
              onChange={selectSupply}
            />
          </Input.Wrapper>
          <Input.Wrapper label={t.runMode} description={t.modes[mode]!.desc} size="xs" maw={420}>
            <SegmentedControl
              size="xs"
              value={mode}
              onChange={(v) => setMode(v as RunMode)}
              data={(['free', 'capped', 'follow'] as const).map((m) => ({ value: m, label: t.modes[m]!.label }))}
            />
          </Input.Wrapper>
          <TextInput
            size="xs"
            w={200}
            label={t.runName}
            placeholder={t.runNamePlaceholder}
            maxLength={RUN_NAME_MAX}
            value={runName}
            onChange={(e) => setRunName(e.currentTarget.value)}
          />
          <Group gap="xs">
            <Button onClick={submit} loading={busy} disabled={active(run)}>
              {t.run}
            </Button>
            {active(run) && (
              <Button variant="outline" color="red" onClick={cancel}>
                {t.cancel}
              </Button>
            )}
          </Group>
          {runs.length > 0 && (
            <Select
              size="xs"
              w={260}
              label={t.history}
              data={runs.map((r) => ({ value: r.id, label: runLabel(r) }))}
              value={run?.id ?? null}
              onChange={(id) => id && openRun(id).catch(fail)}
              allowDeselect={false}
            />
          )}
          {runs.length > 0 && (
            <Button size="xs" variant="default" onClick={() => setManaging(true)}>
              {t.manage}
            </Button>
          )}
        </Group>
        {run && (
          <Box mt="sm">
            {polling.stalled !== null && (
              <Group gap="xs" mb="xs">
                <Text size="xs" c="red">
                  {t.pollStalled(polling.stalled)}
                </Text>
                <Button size="compact-xs" variant="light" onClick={polling.reconnect}>
                  {t.reconnect}
                </Button>
              </Group>
            )}
            <RunPanel
              run={run}
              statusText={statusText(run)}
              logOpened={logOpen}
              onToggleLog={() => setLogOpen((o) => !o)}
              results={resultTables}
            />
          </Box>
        )}
      </Paper>

      {result ? (
        // a render error in one run's charts must not remove the controls, history and log above
        <ErrorBoundary compact resetKey={run?.id}>
          {/* the six KPI cards in one row on a wide screen; they wrap on narrow ones */}
          <SimpleGrid cols={{ base: 1, xs: 2, md: 3, lg: 6 }} spacing="sm">
            <KpiCard
              label={`${t.yearCost} (${t.costUnit})`}
              values={shownYears.map((y) => ({ year: y, value: fmt(yearCost(result, y) / 1e9, 1) }))}
            />
            <KpiCard
              label={`${result.carbonCharge ? t.costExclCarbon : t.cost} (${t.costUnit})`}
              values={shownYears.map((y) => ({ year: y, value: fmt(cumulativeCost(result, y) / 1e9, 1) }))}
            />
            <KpiCard
              label={t.co2}
              values={shownYears.map((y) => ({ year: y, value: fmt(toMt(result.emissions.find((e) => e.year === y)?.co2 ?? 0), 1) }))}
            />
            <KpiCard label={t.renewable} values={shownYears.map((y) => ({ year: y, value: fmtPct(renewableShare(y)) }))} />
            <KpiCard
              label={t.cleanFuels}
              values={shownYears.map((y) => ({ year: y, value: fmtPct(toPct(cleanFuelShare(result, y))) }))}
            />
            <KpiCard
              label={t.imported}
              values={shownYears.map((y) => ({ year: y, value: fmtPct(toPct(importedShare(result, supply.sources, y))) }))}
            />
          </SimpleGrid>
          {/* a second row of KPIs: the natural gas the model uses, cumulative from the base year */}
          <SimpleGrid cols={{ base: 1, xs: 2, md: 3, lg: 6 }} spacing="sm">
            <KpiCard
              label={`${t.gasUse} (${t.gasUnit})`}
              values={shownYears.map((y, i) => ({
                year: y,
                value: fmt(cumulativeGasBcm(result, y), 1),
                hint: i === 0 && result.years[0] !== undefined ? t.gasUseFrom(result.years[0]) : undefined,
              }))}
            />
          </SimpleGrid>
          {/* RTL: the first cell is the top right one. Total energy, electricity, capacity, emissions. */}
          <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
            <ChartCard
              title={t.endUseTitle}
              fileStem={`${demand.name}-osemosys-final-energy`}
              csv={() => tableCsv(endUse)}
              toPng={() => endUseRef.current?.toPng() ?? null}
              footer={t.endUseNote(HISTORY_UNTIL)}
            >
              {endUse.length > 0 ? (
                <StackedAreaChart
                  ref={endUseRef}
                  years={years}
                  stacked={endUseBands}
                  compare={[{ name: t.compareEndUse, values: dashboardFinal }]}
                  unit={energyInfo.unit}
                  unitMenu={<EnergyUnitSelect />}
                  digits={energyInfo.digits}
                  targetYear={targetYear}
                  height={360}
                />
              ) : (
                <Center h={360}>
                  <Text size="sm" c="dimmed">
                    {t.noEndUse}
                  </Text>
                </Center>
              )}
              <GroupToggles groups={endUseGroups} />
            </ChartCard>
            <ChartCard
              title={t.productionTitle}
              fileStem={`${demand.name}-osemosys-production`}
              csv={() => tableCsv(production)}
              toPng={() => prodRef.current?.toPng() ?? null}
              footer={t.productionNote}
            >
              <StackedAreaChart
                ref={prodRef}
                years={years}
                stacked={productionBands}
                compare={[
                  { name: t.compareElecDemand, values: dashboardElec },
                  { name: t.compareProduction, values: dashboard.twh, color: SCENARIO_LINE_COLOR },
                ]}
                unit="TWh"
                digits={1}
                targetYear={targetYear}
                height={360}
              />
              <GroupToggles groups={productionGroups} />
            </ChartCard>
            <ChartCard
              title={t.capacityTitle}
              fileStem={`${demand.name}-osemosys-capacity`}
              csv={() => tableCsv(capacity)}
              toPng={() => capRef.current?.toPng() ?? null}
              footer={t.sampleNote}
            >
              <StackedAreaChart
                ref={capRef}
                years={years}
                stacked={capacityBands}
                compare={[{ name: t.compareCapacity, values: dashboard.gw }]}
                unit="GW"
                digits={1}
                targetYear={targetYear}
                height={360}
              />
              <GroupToggles groups={capacityGroups} />
            </ChartCard>
            <ChartCard
              title={t.emissionsTitle}
              fileStem={`${demand.name}-osemosys-emissions`}
              csv={() => tableCsv(emissions)}
              toPng={() => emissionsRef.current?.toPng() ?? null}
              footer={t.emissionsNote}
            >
              <StackedAreaChart
                ref={emissionsRef}
                years={years}
                stacked={emissionsBands}
                compare={[
                  { name: t.compareEmissions, values: dashboardCo2 },
                  ...(emissionsTarget ? [{ name: t.targetLine, values: emissionsTarget, color: '#087f5b' }] : []),
                ]}
                unit={he.topBar.unitLabel.co2}
                digits={1}
                targetYear={targetYear}
                height={360}
              />
              {result.emissionTarget && <ImpliedPrice target={result.emissionTarget} />}
              <GroupToggles groups={emissionsGroups} />
            </ChartCard>
          </SimpleGrid>
        </ErrorBoundary>
      ) : (
        !active(run) && (
          <Text c="dimmed" size="sm">
            {t.noResult}
          </Text>
        )
      )}
      <RunsManager opened={managing} onClose={() => setManaging(false)} describe={describeRun} onChanged={runsChanged} />
    </Stack>
  );
}
