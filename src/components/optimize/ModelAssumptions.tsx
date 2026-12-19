import { Collapse, Paper, Stack, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { useState } from 'react';
import { he } from '../../i18n/he';
import { carbonSummary } from '../../model/carbonShape';
import { toPct, toUsdPerTonne } from '../../model/units';
import { useDemandStore } from '../../store/demandStore';
import { useModelStore } from '../../store/modelStore';
import { useSupplyStore } from '../../store/supplyStore';
import { useLcoe } from '../../store/useLcoe';
import { fmt } from '../../utils/format';
import { NEUTRAL_GRAY, sourceColors } from '../charts/palette';
import { PANEL_COLLAPSE_MS, withBusyCursor } from '../controls/busy';
import { DisclosureToggle } from '../controls/Disclosure';
import classes from './ModelAssumptions.module.css';
import { SourceIcon } from './SourceIcon';
import { SystemBox } from './SystemBox';
import { TechnologyTable } from './TechnologyTable';

/** The sources of the active supply scenario as a grid of icons: lit when on, dim when off, a click toggles. */
function SourceGrid() {
  const sources = useSupplyStore((s) => s.scenario.sources);
  const updateSource = useSupplyStore((s) => s.updateSource);
  return (
    <div className={classes.grid} role="group" aria-label={he.assumptions.grid.label}>
      {sources.map((s) => {
        const text = he.assumptions.grid.tile(s.label, s.enabled);
        return (
          <Tooltip key={s.key} label={text} openDelay={150}>
            <UnstyledButton
              className={`${classes.tile} ${s.enabled ? '' : classes.off}`}
              style={{ ['--c' as string]: sourceColors[s.key] ?? NEUTRAL_GRAY }}
              aria-pressed={s.enabled}
              aria-label={text}
              onClick={() => withBusyCursor(() => updateSource(s.key, { enabled: !s.enabled }))}
            >
              <SourceIcon sourceKey={s.key} size={22} />
            </UnstyledButton>
          </Tooltip>
        );
      })}
    </div>
  );
}

/**
 * "Model assumptions" on the optimisation tab: its own tinted panel. The header row (triangle, title and a summary of the
 * carbon price, emissions target, discount rate and disabled sources) and the grid of source icons are always shown (a click on an icon
 * turns that source on or off in the active supply scenario); the body, closed by default, holds the "system and prices"
 * box (carbon price path, discount rate, reserve factor, fuel prices) and the technology table.
 */
export function ModelAssumptions() {
  const t = he.assumptions;
  const [opened, setOpened] = useState(false);
  const off = useSupplyStore((s) => s.scenario.sources.filter((x) => !x.enabled).length);
  const { system } = useLcoe();
  const sum = carbonSummary(system.carbonPrice);
  const carbon =
    sum.kind === 'none'
      ? t.carbonZero
      : sum.kind === 'flat'
        ? t.carbonFlat(fmt(toUsdPerTonne(sum.price), 0))
        : t.carbonRising(fmt(toUsdPerTonne(sum.from), 0), fmt(toUsdPerTonne(sum.to), 0));
  const rate = `${fmt(toPct(system.discountRate), 1)}%`;
  const horizon = useDemandStore((s) => s.scenario.horizonYear);
  const emissionTarget = useModelStore((s) => s.overrides.emissionTarget);
  const target =
    emissionTarget === undefined
      ? undefined
      : emissionTarget === 0
        ? t.targetNetZero(horizon)
        : t.targetShort(fmt(toPct(emissionTarget), 0), horizon);
  return (
    <Paper withBorder radius="md" p="sm" className={classes.panel}>
      <DisclosureToggle
        label={
          <>
            <Text span fw={600} size="sm" c="var(--mantine-color-text)">
              {t.title}
            </Text>
            <Text span size="xs" c="dimmed" ms="sm">
              {t.summary(carbon, rate, off, target)}
            </Text>
          </>
        }
        opened={opened}
        onToggle={() => setOpened((o) => !o)}
        durationMs={PANEL_COLLAPSE_MS}
      />
      <SourceGrid />
      <Collapse expanded={opened} transitionDuration={PANEL_COLLAPSE_MS}>
        <Stack gap="xs" mt="sm">
          <Text size="xs" c="dimmed">
            {t.intro}
          </Text>
          <SystemBox />
          <TechnologyTable />
          <Text size="xs" c="dimmed">
            {t.note(carbon, rate)}
          </Text>
        </Stack>
      </Collapse>
    </Paper>
  );
}
