import { Button, Group, PasswordInput, Select, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useEffect, useState } from 'react';
import { api, type ScenarioMeta } from '../../api/client';
import { he } from '../../i18n/he';
import type { useScenarioActions } from '../../io/useScenarioActions';
import { useApiStore } from '../../store/apiStore';
import { Card, PairRow } from './actionParts';
import { ServerIcon } from './icons';

/**
 * The server card (only when the server is available): save to the server, and choose and open (or delete) a saved scenario. In the tracking tab: the tasks.
 * When the server requires a token, the token field is here (it is kept in the browser only).
 */
export function ServerCard({
  opened,
  tab,
  actions,
  run,
}: {
  opened: boolean;
  tab: 'plan' | 'tracking';
  actions: ReturnType<typeof useScenarioActions>;
  run: (fn: () => void) => () => void;
}) {
  const t = he.server;
  const health = useApiStore((s) => s.health);
  const token = useApiStore((s) => s.token);
  const setToken = useApiStore((s) => s.setToken);
  const [list, setList] = useState<ScenarioMeta[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const kinds = tab === 'plan' ? ['demand', 'supply'] : ['projects'];
  useEffect(() => {
    if (opened) api.listScenarios().then(setList).catch(() => setList([]));
  }, [opened]);
  const shown = list.filter((m) => kinds.includes(m.kind));
  const remove = async () => {
    if (!picked) return;
    try {
      await api.deleteScenario(picked);
      setList((l) => l.filter((m) => m.id !== picked));
      setPicked(null);
      notifications.show({ color: 'gray', message: t.deleted });
    } catch {
      notifications.show({ color: 'red', message: t.error });
    }
  };
  return (
    <Card icon={<ServerIcon />} color="cyan" title={t.sectionTitle} description={t.sectionDesc}>
      {health?.tokenRequired && (
        <PasswordInput
          size="xs"
          autoComplete="off"
          placeholder={t.token}
          aria-label={t.token}
          title={t.tokenHint}
          value={token}
          onChange={(e) => setToken(e.currentTarget.value)}
        />
      )}
      {tab === 'plan' ? (
        <PairRow
          label={t.save}
          color="cyan"
          onDemand={run(() => actions.saveToServer('demand'))}
          onSupply={run(() => actions.saveToServer('supply'))}
        />
      ) : (
        <Button size="xs" variant="light" color="cyan" onClick={run(() => actions.saveToServer('projects'))}>
          {t.save}
        </Button>
      )}
      {shown.length ? (
        <Group gap={6} wrap="nowrap">
          <Select
            size="xs"
            flex={1}
            placeholder={t.pick}
            aria-label={t.pick}
            data={shown.map((m) => ({ value: m.id, label: `${t.kinds[m.kind]} · ${m.name}` }))}
            value={picked}
            onChange={setPicked}
            comboboxProps={{ withinPortal: true }}
          />
          <Button size="xs" color="cyan" disabled={!picked} onClick={run(() => picked && actions.openFromServer(picked))}>
            {t.open}
          </Button>
          <Button size="xs" variant="subtle" color="red" disabled={!picked} onClick={remove}>
            {t.delete}
          </Button>
        </Group>
      ) : (
        <Text size="xs" c="dimmed">
          {t.none}
        </Text>
      )}
    </Card>
  );
}
