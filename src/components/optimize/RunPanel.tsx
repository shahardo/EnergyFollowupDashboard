import { Badge, Group, Paper, Stack, Text } from '@mantine/core';
import type { Run } from '../../api/client';
import { he } from '../../i18n/he';
import classes from './ModelAssumptions.module.css';
import { RunLog } from './RunLog';
import { RunParametersPanel } from './RunParametersPanel';
import { RunResultsPanel } from './RunResultsPanel';
import type { ResultMeasure, ResultSeries } from './resultTables';

const STATUS_COLOR = { queued: 'gray', running: 'blue', done: 'teal', failed: 'red', cancelled: 'gray' } as const;

/**
 * The run on display, in the same tinted panel as "model assumptions" (`ModelAssumptions.module.css`): a header row
 * with the run's name and a status badge, and under it the solver output and the run's parameters, each behind a
 * rotating-triangle handle, and (once the run is done) its results as tables.
 */
export function RunPanel({
  run,
  statusText,
  logOpened,
  onToggleLog,
  results,
}: {
  run: Run;
  statusText: string;
  logOpened: boolean;
  onToggleLog: () => void;
  /** The finished run's per-source series (display units) and years; null while there is no result. */
  results: { years: number[]; series: Record<ResultMeasure, ResultSeries[]>; energyUnit: string } | null;
}) {
  const t = he.optimize;
  return (
    <Paper withBorder radius="md" p="sm" className={classes.panel}>
      <Group gap="sm" wrap="wrap">
        <Text span fw={600} size="sm">
          {run.name || t.runPanelTitle}
        </Text>
        <Badge variant="light" color={STATUS_COLOR[run.status]} tt="none" fw={500}>
          {statusText}
        </Badge>
      </Group>
      <Stack gap={2} mt={4}>
        <RunLog runId={run.id} status={run.status} opened={logOpened} onToggle={onToggleLog} />
        <RunParametersPanel runId={run.id} />
        {results && <RunResultsPanel runId={run.id} years={results.years} series={results.series} energyUnit={results.energyUnit} />}
      </Stack>
    </Paper>
  );
}
