import { toGW } from '../../model/units';
import {
  ActionIcon,
  Button,
  Checkbox,
  Collapse,
  Group,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { he } from '../../i18n/he';
import { api } from '../../api/client';
import { AUTOFILL_STEP_YEARS, autoAdjust } from '../../model/autofill';
import { FIRM_CREDIT_MIN } from '../../model/constants';
import { useSeries } from '../../store/useSeries';
import { useApiStore } from '../../store/apiStore';
import { useDemandStore } from '../../store/demandStore';
import { useSupplyStore } from '../../store/supplyStore';
import { useUiStore } from '../../store/uiStore';
import { fmt } from '../../utils/format';
import { colorFor, sourceColors } from '../charts/palette';
import { PlayIcon } from '../layout/icons';
import { ItemIcon } from './ItemIcon';

/** Changes smaller than the displayed precision (0.1 GW) are not included in the message. */
const MIN_NOTIFY_GW = 0.05;

/**
 * The auto-adjust panel (autoAdjust): run, undo, and choosing the sources that take part in the fill.
 * Starts collapsed; when collapsed, a ▶ button next to the title runs the adjustment without opening it.
 */
export function AutoFillPanel() {
  const scenario = useSupplyStore((s) => s.scenario);
  const setFillPriority = useSupplyStore((s) => s.setFillPriority);
  const applyAutoFill = useSupplyStore((s) => s.applyAutoFill);
  const undo = useSupplyStore((s) => s.undoAutoFill);
  const canUndo = useSupplyStore((s) => s.previous !== null);
  const { totals } = useSeries();
  const open = useUiStore((s) => s.autofillOpen);
  const setOpen = useUiStore((s) => s.setAutofillOpen);
  const t = he.autofill;
  const apiOnline = useApiStore((s) => s.status === 'online');
  const demandScenario = useDemandStore((s) => s.scenario);

  // The fill order is the order in fillPriority; a source that is ticked joins its end.
  const included = new Set(scenario.fillPriority);
  const onToggle = (key: string, on: boolean) =>
    setFillPriority(
      on ? [...scenario.fillPriority.filter((k) => k !== key), key] : scenario.fillPriority.filter((k) => k !== key),
    );

  // On the server (when available) the Python engine computes; otherwise, or if the request failed, the same calculation in the browser (the results are identical).
  const adjust = async () => {
    if (apiOnline) {
      try {
        return await api.autoAdjust(demandScenario, scenario);
      } catch {
        /* fall back to the calculation in the browser */
      }
    }
    return autoAdjust(totals, scenario);
  };

  const run = async () => {
    const { scenario: next, added, removed: dropped } = await adjust();
    // The messages are in GW (the display unit); the result is in W.
    const visible = ([, gw]: [string, number]) => gw >= MIN_NOTIFY_GW;
    const inGW = (r: Record<string, number>) => Object.entries(r).map(([k, w]) => [k, toGW(w)] as [string, number]);
    const entries = inGW(added).filter(visible);
    const removed = inGW(dropped).filter(visible);
    if (entries.length === 0 && removed.length === 0) {
      notifications.show({ color: 'gray', message: t.nothing });
      return;
    }
    applyAutoFill(next);
    const labels = new Map(scenario.sources.map((s) => [s.key, s.label]));
    const label = (k: string) => labels.get(k) ?? k;
    notifications.show({
      color: 'teal',
      title: t.done,
      message: [
        ...entries.map(([k, gw]) => t.added(label(k), fmt(gw))),
        ...removed.map(([k, gw]) => t.removed(label(k), fmt(gw))),
      ].join(' · '),
    });
  };

  return (
    <Paper withBorder p="sm" radius="md">
      <Group wrap="nowrap" gap="xs">
        <UnstyledButton onClick={() => setOpen(!open)} aria-expanded={open} aria-label={t.toggle}>
          <Title order={2} fz="md">
            {t.title}
          </Title>
        </UnstyledButton>
        {/* Collapsed: a "play" button next to the title on the left, which runs the adjustment without opening the panel. */}
        {!open && (
          <ActionIcon variant="light" color="teal" size="lg" radius="xl" aria-label={t.run} title={t.run} onClick={run}>
            <PlayIcon />
          </ActionIcon>
        )}
        {/* The rest of the row opens and closes on a click (a mouse convenience); the accessible button is the title. */}
        <div
          onClick={() => setOpen(!open)}
          style={{
            flex: 1,
            alignSelf: 'stretch',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            cursor: 'pointer',
          }}
        >
          <Text
            c="dimmed"
            aria-hidden
            style={{ transition: 'transform 150ms', transform: open ? 'rotate(180deg)' : undefined }}
          >
            ▾
          </Text>
        </div>
      </Group>
      <Collapse expanded={open}>
        <Stack gap="xs" mt="xs">
          <Group gap={6}>
            <Button size="xs" onClick={run}>
              {t.run}
            </Button>
            <Button size="xs" variant="default" onClick={undo} disabled={!canUndo}>
              {t.undo}
            </Button>
          </Group>
          <Text size="xs" c="dimmed">
            {t.explain(AUTOFILL_STEP_YEARS, FIRM_CREDIT_MIN)}
          </Text>
          <Text size="xs" fw={600}>
            {t.sourcesTitle}
          </Text>
          <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="xs" verticalSpacing={6}>
            {scenario.sources.map((s, i) => (
              <Checkbox
                key={s.key}
                size="xs"
                checked={included.has(s.key)}
                onChange={(e) => onToggle(s.key, e.currentTarget.checked)}
                aria-label={t.include(s.label)}
                label={
                  <Group gap={6} wrap="nowrap">
                    <ItemIcon iconKey={s.key} color={colorFor(sourceColors, s.key, i)} />
                    <Text size="sm" c={s.enabled ? undefined : 'dimmed'}>
                      {s.label}
                    </Text>
                  </Group>
                }
              />
            ))}
          </SimpleGrid>
          <Text size="xs" c="dimmed">
            {t.sourcesHint}
          </Text>
        </Stack>
      </Collapse>
    </Paper>
  );
}
