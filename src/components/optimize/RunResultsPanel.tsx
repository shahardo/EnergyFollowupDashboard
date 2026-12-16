import { Button, Group, SegmentedControl, Text } from '@mantine/core';
import { useMemo, useState } from 'react';
import { he } from '../../i18n/he';
import { toCsv } from '../../io/csvExport';
import { downloadText } from '../../io/download';
import { notifyError } from '../../utils/notify';
import { PANEL_COLLAPSE_MS } from '../controls/busy';
import { Disclosure } from '../controls/Disclosure';
import { ParamTableView } from './ParamTableView';
import { resultTable, type ResultMeasure, type ResultSeries } from './resultTables';

const MEASURES: ResultMeasure[] = ['capacity', 'production', 'emissions'];

/**
 * The run's results as tables, a third panel under the solver output and the parameters: installed power (GW), electricity
 * generated (TWh) and CO₂ emissions (Mt) per source and year. It shows every 5th year; "all years" expands it (the CSV always
 * has every year). Its series are the ones the charts draw, so the tables and the charts agree.
 */
export function RunResultsPanel({
  years,
  series,
  runId,
}: {
  years: number[];
  series: Record<ResultMeasure, ResultSeries[]>;
  runId: string;
}) {
  const t = he.optimize.results;
  const [opened, setOpened] = useState(false);
  const [measure, setMeasure] = useState<ResultMeasure>('capacity');
  const [allYears, setAllYears] = useState(false);

  const table = useMemo(() => resultTable(series[measure], years, measure, allYears), [series, years, measure, allYears]);

  const csv = () => {
    const full = resultTable(series[measure], years, measure, true);
    downloadText(`osemosys-${runId}-${measure}.csv`, toCsv([full.head, ...full.rows.map((r) => r.map((c) => c ?? ''))]), 'text/csv').catch(
      (e) => notifyError(e),
    );
  };

  return (
    <Disclosure label={t.title} opened={opened} onToggle={() => setOpened((o) => !o)} durationMs={PANEL_COLLAPSE_MS}>
      <Text size="xs" c="dimmed" mt={4} mb="xs">
        {t.hint}
      </Text>
      <Group gap="sm" mb="xs" wrap="wrap">
        <SegmentedControl
          size="xs"
          value={measure}
          onChange={(v) => setMeasure(v as ResultMeasure)}
          data={MEASURES.map((m) => ({ value: m, label: t.measures[m] }))}
        />
        <Button size="compact-xs" variant="default" onClick={() => setAllYears((a) => !a)} aria-pressed={allYears}>
          {allYears ? t.fewerYears : t.allYears}
        </Button>
        <Button size="compact-xs" variant="default" onClick={csv} ms="auto">
          {he.optimize.params.csv}
        </Button>
      </Group>
      <ParamTableView table={table} boldLastRow />
    </Disclosure>
  );
}
