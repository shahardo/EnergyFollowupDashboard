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
import { ColorSquare } from './inputs';

/** שינויים קטנים מהדיוק המוצג (0.1 GW) לא נכנסים להודעה. */
const MIN_NOTIFY_GW = 0.05;

/**
 * פאנל ההתאמה האוטומטית (autoAdjust): הרצה, ביטול, ובחירת המקורות שמשתתפים בהשלמה.
 * מתחיל מקופל; במצב מקופל כפתור ▶ ליד הכותרת מריץ את ההתאמה בלי לפתוח אותו.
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

  // סדר המילוי הוא הסדר ב-fillPriority; מקור שמסמנים מצטרף לסופו.
  const included = new Set(scenario.fillPriority);
  const onToggle = (key: string, on: boolean) =>
    setFillPriority(
      on ? [...scenario.fillPriority.filter((k) => k !== key), key] : scenario.fillPriority.filter((k) => k !== key),
    );

  // בשרת (כשהוא זמין) מנוע ה-Python מחשב; אחרת, או אם הבקשה נכשלה, אותו חישוב בדפדפן (התוצאות זהות).
  const adjust = async () => {
    if (apiOnline) {
      try {
        return await api.autoAdjust(demandScenario, scenario);
      } catch {
        /* חוזרים לחישוב בדפדפן */
      }
    }
    return autoAdjust(totals, scenario);
  };

  const run = async () => {
    const { scenario: next, added, removed: dropped } = await adjust();
    // ההודעות ב-GW (יחידת התצוגה); התוצאה ב-W.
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
        {/* מכווץ: כפתור "נגן" צמוד לכותרת משמאל, שמריץ את ההתאמה בלי לפתוח את הפאנל. */}
        {!open && (
          <ActionIcon variant="light" color="teal" size="lg" radius="xl" aria-label={t.run} title={t.run} onClick={run}>
            <PlayIcon />
          </ActionIcon>
        )}
        {/* שאר השורה פותח וסוגר בלחיצה (נוחות לעכבר); הכפתור הנגיש הוא הכותרת. */}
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
      <Collapse in={open}>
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
                    <ColorSquare color={colorFor(sourceColors, s.key, i)} />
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
