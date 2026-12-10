import { defaultMaxPower } from '../data/trilemma';
import { kpiYears } from '../model/kpis';
import { factorsOf } from '../model/fuel';
import { toMt, toPct, toTWh } from '../model/units';
import { Alert, Button, Group, Paper, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useDebouncedValue } from '@mantine/hooks';
import { useMemo, useRef } from 'react';
import { ChartCard } from '../components/charts/ChartCard';
import type { ChartHandle } from '../components/charts/echartsCore';
import { colorFor, sourceColors } from '../components/charts/palette';
import { GroupToggles, useGroupBands } from '../components/charts/GroupToggles';
import { StackedAreaChart } from '../components/charts/StackedAreaChart';
import { sourceCategoryGroups } from '../components/plan/supplyGroups';
import { KpiCard } from '../components/layout/KpiCard';
import { OptionsPanel, WeightsPanel } from '../components/priority/PriorityControls';
import { RankingTable } from '../components/priority/RankingTable';
import { he } from '../i18n/he';
import { supplyCsv } from '../io/csvExport';
import { computeGap } from '../model/gap';
import { capsOf, idealSupply, meritScore, mixMetrics, startRangesOf } from '../model/priority';
import { computeSupply } from '../model/supply';
import { usePriorityStore, useScoreOf } from '../store/priorityStore';
import { useSeries } from '../store/useSeries';
import { useSupplyStore } from '../store/supplyStore';
import { useUiStore } from '../store/uiStore';
import { fmt, fmtPct } from '../utils/format';

/** How long the ideal curve waits after the last change of a weight or threshold (ms). */
const IDEAL_DEBOUNCE_MS = 150;

/**
 * The channel priority tab: weights for the considerations (sustainability, price, security, feasibility), a ranking of the 14 channels by the weighted score,
 * and the ideal supply curve built by the ranking from the existing fleet (idealSupply), against the active scenario. A button applies it
 * to the active supply scenario (with undo).
 */
export function PriorityPage() {
  const scenario = useSupplyStore((s) => s.scenario);
  const applyAutoFill = useSupplyStore((s) => s.applyAutoFill);
  const undo = useSupplyStore((s) => s.undoAutoFill);
  const canUndo = useSupplyStore((s) => s.previous !== null);
  const weights = usePriorityStore((s) => s.weights);
  const minFeasibility = usePriorityStore((s) => s.minFeasibility);
  const retireBelow = usePriorityStore((s) => s.retireBelow);
  const retireByYear = usePriorityStore((s) => s.retireByYear);
  const resetScores = usePriorityStore((s) => s.resetScores);
  const scoreOf = useScoreOf();
  const targetYear = useUiStore((s) => s.targetYear);
  const { years, totals, supplyPoints, gap } = useSeries();
  const chartRef = useRef<ChartHandle>(null);
  const t = he.priority;

  // The cap and the start years of a channel are fields of the active supply scenario's sources (edited in the table).
  const maxPower = useMemo(() => capsOf(scenario, defaultMaxPower), [scenario]);
  const startYears = useMemo(() => startRangesOf(scenario), [scenario]);
  // The ideal curve is rebuilt from the weights and thresholds: while a slider is dragged it waits for a short pause
  // instead of running `idealSupply` on every tick (the sliders themselves follow the store at once).
  const [options] = useDebouncedValue({ weights, minFeasibility, retireBelow, retireByYear }, IDEAL_DEBOUNCE_MS);
  const result = useMemo(
    () => idealSupply(totals, scenario, scoreOf, { ...options, maxPower, startYears }),
    [totals, scenario, scoreOf, options, maxPower, startYears],
  );
  const idealPoints = useMemo(() => computeSupply(result.scenario, years), [result, years]);
  const idealGap = useMemo(() => computeGap(totals, idealPoints, result.scenario), [totals, idealPoints, result]);
  const factors = useMemo(() => factorsOf(scenario.sources), [scenario.sources]);
  const idealMix = useMemo(() => mixMetrics(idealPoints, scoreOf, factors), [idealPoints, scoreOf, factors]);
  const activeMix = useMemo(() => mixMetrics(supplyPoints, scoreOf, factors), [supplyPoints, scoreOf, factors]);

  // The series always has years (the schema needs horizon > base); the fallback only keeps a bad state from crashing.
  const baseYear = years[0] ?? targetYear;
  const horizonYear = years.at(-1) ?? targetYear;
  const shownYears = kpiYears(targetYear, horizonYear, years);
  const at = <T extends { year: number }>(xs: T[], y: number) => xs.find((x) => x.year === y);

  // ── The chart ───────────────────────────────────────────────────────────
  const stackedBySource = useMemo(
    () =>
      result.scenario.sources
        .filter((s) => idealPoints.some((p) => p.source === s.key && toTWh(p.energy) > 0.005))
        .map((s) => ({
          key: s.key,
          name: s.label,
          color: colorFor(sourceColors, s.key, result.scenario.sources.indexOf(s)),
          values: idealPoints.filter((p) => p.source === s.key).map((p) => toTWh(p.energy)),
        })),
    [result, idealPoints],
  );
  // Grouped by supply category (the shared expand state; handles under the chart).
  const groups = useMemo(() => sourceCategoryGroups(stackedBySource), [stackedBySource]);
  const stacked = useGroupBands(groups);
  const line = useMemo(() => ({ name: he.plan.netDemand, values: totals.map((d) => toTWh(d.energy)) }), [totals]);
  const compare = useMemo(
    () => [{ name: t.activeLine(scenario.name), values: gap.map((g) => toTWh(g.supplyEnergy)) }],
    [gap, scenario.name, t],
  );

  const apply = () => {
    applyAutoFill(result.scenario);
    notifications.show({ color: 'teal', message: t.applied(scenario.name) });
  };

  const kpis = [
    {
      label: t.kpi.co2,
      value: (m: (typeof idealMix)[number]) => fmt(toMt(m.co2), 1),
    },
    {
      label: t.kpi.merit,
      value: (m: (typeof idealMix)[number]) => fmt(meritScore(m.score, weights), 1),
    },
    {
      label: t.kpi.feasibility,
      value: (m: (typeof idealMix)[number]) => fmtPct(toPct(m.score.feasibility)),
    },
  ];

  return (
    <Stack gap="sm">
      <div>
        <Title order={2} fz="md">
          {t.title}
        </Title>
        <Text size="xs" c="dimmed">
          {t.hint}
        </Text>
      </div>

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="sm">
        <WeightsPanel />
        <OptionsPanel />
      </SimpleGrid>

      {result.shortfall.length > 0 && (
        <Alert color="red" variant="light">
          {t.shortfall(
            result.shortfall.length > 3
              ? `${result.shortfall[0]!.year}–${result.shortfall[result.shortfall.length - 1]!.year}`
              : result.shortfall.map((s) => s.year).join(', '),
          )}
        </Alert>
      )}

      <SimpleGrid cols={{ base: 1, xs: 2, lg: 4 }} spacing="sm">
        {kpis.map((k) => (
          <KpiCard
            key={k.label}
            label={k.label}
            values={shownYears.map((y) => {
              const m = at(idealMix, y);
              const a = at(activeMix, y);
              return { year: y, value: m ? k.value(m) : '–', hint: a ? t.kpi.active(k.value(a)) : undefined };
            })}
          />
        ))}
        <KpiCard
          label={t.kpi.renewable}
          values={shownYears.map((y) => {
            const g = at(idealGap, y);
            const a = at(gap, y);
            return {
              year: y,
              value: g ? fmtPct(toPct(g.renewableShare)) : '–',
              hint: a ? t.kpi.active(fmtPct(toPct(a.renewableShare))) : undefined,
            };
          })}
        />
      </SimpleGrid>

      <ChartCard
        title={t.chartTitle}
        fileStem={`${scenario.name}-ideal`}
        csv={() => supplyCsv(idealGap, idealPoints, result.scenario.sources)}
        toPng={() => chartRef.current?.toPng() ?? null}
        footer={`${t.chartFooter} ${he.sampleData}`}
      >
        <StackedAreaChart
          ref={chartRef}
          years={years}
          stacked={stacked}
          line={line}
          lineSolid
          compare={compare}
          unit="TWh"
          targetYear={targetYear}
          height={360}
        />
        <GroupToggles groups={groups} />
      </ChartCard>

      <Paper withBorder p="sm" radius="md">
        <Group justify="space-between" mb={4} wrap="wrap" gap="xs">
          <Title order={3} fz="sm">
            {t.rankingTitle}
          </Title>
          <Group gap={6}>
            <Button size="xs" onClick={apply}>
              {t.apply}
            </Button>
            <Button size="xs" variant="default" onClick={undo} disabled={!canUndo}>
              {t.undo}
            </Button>
            <Button size="xs" variant="subtle" color="gray" onClick={resetScores}>
              {t.resetScores}
            </Button>
          </Group>
        </Group>
        <Text size="xs" c="dimmed" mb="xs">
          {t.rankingHint}
        </Text>
        <RankingTable
          scenario={scenario}
          result={result}
          scoreOf={scoreOf}
          maxPower={maxPower}
          startYears={startYears}
          baseYear={baseYear}
          horizonYear={horizonYear}
        />
      </Paper>
    </Stack>
  );
}
