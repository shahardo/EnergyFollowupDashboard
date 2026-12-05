import { Badge, Group, Paper, Stack, Text, Title } from '@mantine/core';
import { he } from '../../i18n/he';
import { toGW, toPct, toTWh } from '../../model/units';
import { useDemandStore } from '../../store/demandStore';
import { useSeries } from '../../store/useSeries';
import { useUiStore } from '../../store/uiStore';
import { fmt, fmtPct, ltr, yearRuns } from '../../utils/format';

/** Coverage at or above this counts as covered (rounding noise of the 0.01 GW grid is not a gap). */
const COVERED = 0.9995;

/**
 * The free mode's coverage numbers (they used to be KPI cards): energy and peak coverage at the target year and the
 * horizon, the gap in TWh / GW, and the years in which the supply falls short of the net demand.
 */
export function CoveragePanel() {
  const { gap } = useSeries();
  const targetYear = useUiStore((s) => s.targetYear);
  const horizonYear = useDemandStore((s) => s.scenario.horizonYear);
  const t = he.coverage;
  const s = he.supply;
  const years = [...new Set([targetYear, horizonYear])].sort((a, b) => a - b);
  const rows = years.map((year) => gap.find((g) => g.year === year)).filter((g) => !!g);
  const short = gap.filter((g) => g.coverage < COVERED || g.peakCoverage < COVERED).map((g) => g.year);
  const color = (share: number) => (share >= COVERED ? 'teal' : share >= 0.9 ? 'orange' : 'red');

  return (
    <Paper withBorder p="sm" radius="md">
      <Title order={3} fz="sm" mb={4}>
        {t.title}
      </Title>
      <Stack gap={4}>
        {rows.map((g) => (
          <Group key={g.year} gap="md" wrap="wrap">
            <Text size="xs" fw={600} w={36} style={{ direction: 'ltr' }}>
              {g.year}
            </Text>
            <Text size="sm">
              {t.energy}:{' '}
              <Text span fw={700} c={color(g.coverage)}>
                {fmtPct(toPct(g.coverage))}
              </Text>{' '}
              <Text span size="xs" c="dimmed">
                {g.gapEnergy > 0 ? `${s.gapShort}: ${ltr(`${fmt(toTWh(g.gapEnergy))} TWh`)}` : s.noGap}
              </Text>
            </Text>
            <Text size="sm">
              {t.peak}:{' '}
              <Text span fw={700} c={color(g.peakCoverage)}>
                {fmtPct(toPct(g.peakCoverage))}
              </Text>{' '}
              <Text span size="xs" c="dimmed">
                {g.peakGap > 0 ? `${s.gapShort}: ${ltr(`${fmt(toGW(g.peakGap))} GW`)}` : s.noGap}
              </Text>
            </Text>
          </Group>
        ))}
        {short.length === 0 ? (
          <Text size="xs" c="dimmed">
            {t.covered}
          </Text>
        ) : (
          <Group gap={6} wrap="wrap">
            <Text size="xs" c="dimmed">
              {t.shortYears}
            </Text>
            <Badge variant="light" color="red" size="sm" style={{ direction: 'ltr' }}>
              {yearRuns(short)}
            </Badge>
          </Group>
        )}
      </Stack>
    </Paper>
  );
}
