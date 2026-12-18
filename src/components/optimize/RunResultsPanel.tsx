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

const MEASURES: ResultMeasure[] = ['capacity', 'production', 'emissions', 'finalEnergy', 'cost'];

/**
 * The run's results as tables, a third panel under the solver output and the parameters: installed power (GW), electricity
 * generated (TWh) and CO₂ emissions (Mt) per source and year. It shows every 5th year; "all years" expands it (the CSV always
 * has every year). Its series are the ones the charts draw, so the tables and the charts agree.
 */
export function RunResultsPanel({
  years,
  series,
  energyUnit,
  runId,
}: {
  years: number[];
  series: Record<ResultMeasure, ResultSeries[]>;
  /** The unit of the final-energy table (the page's total-energy unit). */
  energyUnit: string;
  runId: string;
}) {
  const t = he.optimize.results;
  const [opened, setOpened] = useState(false);
  const [measure, setMeasure] = useState<ResultMeasure>('capacity');
  const [allYears, setAllYears] = useState(false);

  // A run from before the end-use mix / the cost breakdown was saved has no such rows: that table is left out
  const measures = MEASURES.filter((m) => (m !== 'finalEnergy' && m !== 'cost') || series[m].length > 0);
  const shown = measures.includes(measure) ? measure : 'capacity';
  const table = useMemo(
    () => resultTable(series[shown], years, shown, allYears, energyUnit),
    [series, years, shown, allYears, energyUnit],
  );

  const csv = () => {
    const full = resultTable(series[shown], years, shown, true, energyUnit);
    downloadText(`osemosys-${runId}-${shown}.csv`, toCsv([full.head, ...full.rows.map((r) => r.map((c) => c ?? ''))]), 'text/csv').catch(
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
          value={shown}
          onChange={(v) => setMeasure(v as ResultMeasure)}
          data={measures.map((m) => ({ value: m, label: m === 'finalEnergy' ? `${t.measures[m]} (${energyUnit})` : t.measures[m] }))}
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
