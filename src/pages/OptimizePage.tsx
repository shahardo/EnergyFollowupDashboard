import { toGW, toMt, toPct, toTWh } from '../model/units';
import {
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
import { notifications } from '@mantine/notifications';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError, isAbortError, RUN_NAME_MAX, type Run, type RunMode, type RunResult } from '../api/client';
import { latestOnly } from './optimize/latestOnly';
import { isActive as active, useRunPolling } from './optimize/useRunPolling';
import { ChartCard } from '../components/charts/ChartCard';
import { ModelAssumptions } from '../components/optimize/ModelAssumptions';
import { RunPanel } from '../components/optimize/RunPanel';
import { RunsManager } from '../components/optimize/RunsManager';
import { EnergyUnitSelect } from '../components/charts/EnergyUnitSelect';
import { energyFactor, energyUnitInfo } from '../components/plan/unitSeries';
import type { ChartHandle } from '../components/charts/echartsCore';
import { carrierColors, colorFor, demandPresetColors, sourceColors, supplyPresetColors } from '../components/charts/palette';
import { ScenarioSelect } from '../components/plan/ScenarioSelect';
import { DEMAND_PRESETS, SUPPLY_PRESETS } from '../data/baseline';
import { GroupToggles, useGroupBands } from '../components/charts/GroupToggles';
import { StackedAreaChart } from '../components/charts/StackedAreaChart';
import { sourceCategoryGroups } from '../components/plan/supplyGroups';
import { sectorOfCommodity, topSectorOf } from '../data/catalog';
import { groupTotal, type SeriesGroup } from '../model/groups';
import { ErrorBoundary } from '../components/layout/ErrorBoundary';
import { KpiCard } from '../components/layout/KpiCard';
import { he } from '../i18n/he';
import { toCsv } from '../io/csvExport';
import { measureNonElectric } from '../model/carriers';
import { factorsOf, fuelCo2, sourceCo2 } from '../model/fuel';
import { computeSupply } from '../model/supply';
import { useDemandStore } from '../store/demandStore';
import { overridesForRun, useModelStore } from '../store/modelStore';
import { useNonElectric, usePlanSupply } from '../store/usePlanSeries';
import { useSeries } from '../store/useSeries';
import energySystem from '../data/energySystem.json';
import { useSupplyStore } from '../store/supplyStore';
import { useUiStore } from '../store/uiStore';
import { fmt, fmtPct } from '../utils/format';

/** The last year the OSeMOSYS model holds at the scenario's values (`energySystem.json` historyUntil). */
const HISTORY_UNTIL = energySystem.historyUntil;
/** The scenario's own generation line on the generation chart (gray, next to the blue demand line). */
const SCENARIO_LINE_COLOR = '#868e96';

/** כל כמה זמן בודקים הרצה שעוד לא הסתיימה (מילישניות). */
const POLL_MS = 3000;
/** How often a submission that waits for its run looks for the run in the list (so it shows within a second). */
const WATCH_MS = 1000;
/** The emissions key of the fuels burnt in final use (solve.py FINAL_USE_KEY). */
const FINAL_USE = '_finalUse';
/** Whether an emissions key is a final-use one (`_finalUse`, or `_finalUse:<fuel>` from the blends / direct gas). */
const isFinalUse = (key: string) => key === FINAL_USE || key.startsWith(`${FINAL_USE}:`);
/** The name of a final-use band: its fuel (oil products, clean fuels, hydrogen, direct gas), else the group's name. */
const finalUseName = (key: string) => he.optimize.emissionsFuels[key.slice(FINAL_USE.length + 1)] ?? he.optimize.emissionsFinalUse;
/** Its colour in the emissions chart (brown: no source uses it). */
const FINAL_USE_COLOR = '#8d5524';

/**
 * טאב האופטימיזציה: שולח את הביקוש וההיצע הפעילים להרצת OSeMOSYS בשרת, עוקב אחרי ההרצה, ומציג את התוצאה
 * (הספק וייצור לפי מקור, עלות, פליטות) מול התרחיש הפעיל. מוצג רק כשהשרת זמין.
 */
export function OptimizePage() {
  const demand = useDemandStore((s) => s.scenario);
  const supply = useSupplyStore((s) => s.scenario);
  const demandPreset = useDemandStore((s) => s.active);
  const selectDemand = useDemandStore((s) => s.select);
  const supplyPreset = useSupplyStore((s) => s.active);
  const selectSupply = useSupplyStore((s) => s.select);
  const targetYear = useUiStore((s) => s.targetYear);
  const energyUnit = useUiStore((s) => s.energyUnit);
  const overrides = useModelStore((s) => s.overrides);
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
  const plan = usePlanSupply();
  const { totals, years: demandYears } = useSeries();
  const nonElectric = useNonElectric();
  const t = he.optimize;

  const fail = (e: unknown) => {
    if (isAbortError(e)) return; // a request a newer one replaced, or the page closing: nothing to tell the user
    notifications.show({
      color: 'red',
      message:
        e instanceof ApiError
          ? e.status === 401
            ? he.server.tokenNeeded
            : `${he.server.error} (${e.message})`
          : he.server.error,
    });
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
          notifications.show({ color: 'red', message: `${he.server.error} (${e.message})` });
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

  // בטעינה: ההרצות הקודמות, והאחרונה שבהן מוצגת.
  useEffect(() => {
    api
      .listRuns()
      .then((list) => {
        setRuns(list);
        if (list[0]) return openRun(list[0].id);
      })
      .catch(() => undefined);
  }, [openRun]);

  // מעקב אחרי הרצה שעוד לא הסתיימה (בקשה אחת בכל פעם, מבוטלת כשההרצה מתחלפת או כשהדף נסגר).
  useRunPolling(
    run?.id ?? null,
    active(run),
    setRun,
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
    // שרת שמחכה עד סוף ההרצה (RUN_IN_REQUEST, Cloud Run) עונה רק בסופה: בינתיים מציגים את ההרצה הפעילה מהרשימה,
    // כך שהמצב, הלוג והביטול עובדים גם אז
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

  // ── הגרפים: שנות הדשבורד בלבד, מקורות לפי סדר התרחיש, ומולם התרחיש הפעיל ──
  const years = useMemo(
    () => (result ? result.years.filter((y) => y >= demand.baseYear && y <= demand.horizonYear) : []),
    [result, demand.baseYear, demand.horizonYear],
  );
  const labels = useMemo(() => new Map(supply.sources.map((s) => [s.key, s.label])), [supply.sources]);
  const order = useMemo(() => supply.sources.map((s) => s.key), [supply.sources]);
  const series = useCallback(
    (rows: { year: number; source: string }[], value: (r: never) => number) => {
      if (!result) return [];
      const by = new Map(rows.map((r) => [`${r.source}|${r.year}`, value(r as never)]));
      return order
        .map((key, i) => ({
          key,
          name: labels.get(key) ?? key,
          color: colorFor(sourceColors, key, i),
          values: years.map((y) => by.get(`${key}|${y}`) ?? 0),
        }))
        .filter((s) => s.values.some((v) => v > 0.01));
    },
    [result, order, labels, years],
  );
  const capacity = useMemo(
    () => (result ? series(result.capacity, (r: { power: number }) => toGW(r.power)) : []),
    [result, series],
  );
  const production = useMemo(
    () => (result ? series(result.production, (r: { electricity: number }) => toTWh(r.electricity)) : []),
    [result, series],
  );
  const ef = energyFactor(energyUnit);
  const energyInfo = energyUnitInfo(energyUnit);
  const dashboard = useMemo(() => {
    const pts = computeSupply(supply, years);
    const sum = (k: 'power' | 'energy') => years.map((y) => pts.filter((p) => p.year === y).reduce((a, p) => a + p[k], 0));
    return { gw: sum('power').map(toGW), twh: sum('energy').map(toTWh) };
  }, [supply, years]);
  /** The active scenario's net electricity demand (TWh), what the model's generation is compared with. */
  const dashboardElec = useMemo(
    () =>
      years.map((y) => {
        const i = demandYears.indexOf(y);
        return i < 0 ? 0 : toTWh(totals[i].energy);
      }),
    [years, demandYears, totals],
  );
  // תמהיל הנשאים שהמודל בחר (אנרגיה סופית), ומולו האנרגיה הסופית של הדשבורד
  const endUseGroups = useMemo((): SeriesGroup[] => {
    if (!result?.endUse) return [];
    // Each carrier's items are the main sectors (a split heat sector folds into its parent), as in the demand chart.
    const sectorLabel = new Map(demand.sectors.map((s) => [s.key, s.label]));
    const tops = [...new Set(demand.sectors.map((s) => topSectorOf(s.key)))];
    const sum = new Map<string, number>();
    for (const e of result.endUse) {
      const top = topSectorOf(sectorOfCommodity(e.commodity) ?? e.commodity);
      const k = `${e.carrier}|${top}|${e.year}`;
      sum.set(k, (sum.get(k) ?? 0) + e.energy);
      if (!tops.includes(top)) tops.push(top);
    }
    return (['electricity', 'fuels', 'gas'] as const).map((c) => ({
      key: `dcarrier:${c}`,
      name: he.plan.carriers[c],
      color: carrierColors[c],
      children: tops.map((top) => ({
        key: top,
        name: sectorLabel.get(top) ?? top,
        values: years.map((y) => (sum.get(`${c}|${top}|${y}`) ?? 0) * ef),
      })),
    }));
  }, [result, years, ef, demand.sectors]);
  /** The carrier totals (for the CSV, at the detail the chart had before grouping). */
  const endUse = useMemo(
    () =>
      endUseGroups
        .map((g) => ({ name: g.name, color: g.color, values: groupTotal(g, years.length) }))
        .filter((s) => s.values.some((v) => v > 0.01)),
    [endUseGroups, years],
  );
  const dashboardFinal = useMemo(() => {
    const m = measureNonElectric(demand, nonElectric, demandYears);
    return years.map((y) => {
      const i = demandYears.indexOf(y);
      return i < 0 ? 0 : (totals[i].energy + m.fuels[i].netEnergy + m.gas[i].netEnergy) * ef;
    });
  }, [demand, nonElectric, demandYears, totals, years, ef]);
  // Emissions per source (Mt CO₂eq); a run made before emissionsBySource draws its total as one band
  const emissions = useMemo(() => {
    if (!result) return [];
    if (!result.emissionsBySource) {
      const by = new Map(result.emissions.map((e) => [e.year, toMt(e.co2)]));
      return [{ key: 'total', name: t.emissionsTotal, color: '#868e96', values: years.map((y) => by.get(y) ?? 0) }];
    }
    const by = new Map(result.emissionsBySource.map((e) => [`${e.source}|${e.year}`, toMt(e.co2)]));
    // Final-use keys the server sent (`_finalUse:<fuel>`, or a plain `_finalUse` from an older run), in its order
    const finalKeys = [...new Set(result.emissionsBySource.map((e) => e.source))].filter(isFinalUse);
    return [...order, ...finalKeys]
      .map((key, i) => ({
        key,
        name: isFinalUse(key) ? finalUseName(key) : (labels.get(key) ?? key),
        color: isFinalUse(key) ? FINAL_USE_COLOR : colorFor(sourceColors, key, i),
        values: years.map((y) => by.get(`${key}|${y}`) ?? 0),
      }))
      .filter((s) => s.values.some((v) => Math.abs(v) > 0.005));
  }, [result, years, order, labels, t]);
  // The active scenario's emissions, as the scenario-planning tab counts them: electricity (lifecycle) and fuels
  const dashboardCo2 = useMemo(() => {
    const factors = factorsOf(supply.sources);
    const total = new Map<number, number>();
    const add = (year: number, kg: number) => total.set(year, (total.get(year) ?? 0) + kg);
    for (const p of plan.electric) add(p.year, sourceCo2(factors(p.source), p.energy));
    for (const p of plan.fuels) add(p.year, fuelCo2(p.source, p.energy));
    return years.map((y) => toMt(total.get(y) ?? 0));
  }, [plan, supply.sources, years]);

  // Grouped for display (supply categories / carriers → sectors), under the shared expand state; CSV stays per item.
  const productionGroups = useMemo(() => sourceCategoryGroups(production), [production]);
  const capacityGroups = useMemo(() => sourceCategoryGroups(capacity), [capacity]);
  const emissionsGroups = useMemo(() => {
    const power = emissions.filter((b) => !isFinalUse(b.key));
    const fuels = emissions.filter((b) => isFinalUse(b.key));
    // The fuels burnt in final use are one group (expandable into oil products / clean fuels / hydrogen / gas)
    const finalUse = fuels.length
      ? [{ key: `cat:${FINAL_USE}`, name: t.emissionsFinalUse, color: FINAL_USE_COLOR, children: fuels.map(({ key, name, values }) => ({ key, name, values })) }]
      : [];
    return [...sourceCategoryGroups(power), ...finalUse];
  }, [emissions, t]);
  const productionBands = useGroupBands(productionGroups);
  const capacityBands = useGroupBands(capacityGroups);
  const emissionsBands = useGroupBands(emissionsGroups);
  const endUseBands = useGroupBands(endUseGroups);

  /** טבלת CSV של הסדרות: שורה לכל שנה, עמודה לכל מקור. */
  const tableCsv = (rows: { name: string; values: number[] }[]) =>
    toCsv([[he.supply.year, ...rows.map((s) => s.name)], ...years.map((y, i) => [y, ...rows.map((s) => s.values[i])])]);

  // ── המדדים ──
  const kpiYears = [...new Set([targetYear, demand.horizonYear])].filter((y) => years.includes(y));
  const renewable = new Set(supply.sources.filter((s) => s.renewable).map((s) => s.key));
  const renewableShare = (y: number) => {
    const rows = result?.production.filter((p) => p.year === y) ?? [];
    const total = rows.reduce((a, p) => a + p.electricity, 0);
    return total > 0 ? toPct(rows.filter((p) => renewable.has(p.source)).reduce((a, p) => a + p.electricity, 0) / total) : 0;
  };

  const statusText = (r: Run) => {
    switch (r.status) {
      case 'queued':
        return t.status.queued(r.queuePosition ?? 0);
      case 'running':
        return t.status.running(r.startedAt ? Math.max(0, Math.round((Date.now() - Date.parse(r.startedAt)) / 1000)) : 0);
      case 'done':
        return t.status.done(r.seconds ?? 0);
      case 'failed':
        return t.status.failed(r.error ?? '');
      case 'cancelled':
        return t.status.cancelled;
    }
  };
  const describeRun = (r: Run) =>
    `${new Date(r.createdAt).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' })} · ${
      t.modes[r.runMode ?? 'free']?.label ?? ''
    } · ${t.statusWord[r.status]}`;
  const runLabel = (r: Run) => (r.name ? `${r.name} · ${describeRun(r)}` : describeRun(r));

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
          <Input.Wrapper label={t.runMode} description={t.modes[mode].desc} size="xs" maw={420}>
            <SegmentedControl
              size="xs"
              value={mode}
              onChange={(v) => setMode(v as RunMode)}
              data={(['free', 'capped', 'follow'] as const).map((m) => ({ value: m, label: t.modes[m].label }))}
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
            <RunPanel run={run} statusText={statusText(run)} logOpened={logOpen} onToggleLog={() => setLogOpen((o) => !o)} />
          </Box>
        )}
      </Paper>

      {result ? (
        // a render error in one run's charts must not remove the controls, history and log above
        <ErrorBoundary compact resetKey={run?.id}>
          <SimpleGrid cols={{ base: 1, sm: result.carbonCharge ? 4 : 3 }} spacing="sm">
            <KpiCard
              label={`${result.carbonCharge ? t.costExclCarbon : t.cost} (${t.costUnit})`}
              values={[{ year: result.years[result.years.length - 1], value: fmt(result.objective / 1e9, 1) }]}
            />
            {!!result.carbonCharge && (
              <KpiCard
                label={`${t.carbonCharge} (${t.costUnit})`}
                values={[{ year: result.years[result.years.length - 1], value: fmt(result.carbonCharge / 1e9, 1) }]}
              />
            )}
            <KpiCard
              label={t.co2}
              values={kpiYears.map((y) => ({ year: y, value: fmt(toMt(result.emissions.find((e) => e.year === y)?.co2 ?? 0), 1) }))}
            />
            <KpiCard label={t.renewable} values={kpiYears.map((y) => ({ year: y, value: fmtPct(renewableShare(y)) }))} />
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
                compare={[{ name: t.compareEmissions, values: dashboardCo2 }]}
                unit={he.topBar.unitLabel.co2}
                digits={1}
                targetYear={targetYear}
                height={360}
              />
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
