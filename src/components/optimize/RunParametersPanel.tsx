import { Button, Group, Loader, SegmentedControl, Text } from '@mantine/core';
import { useEffect, useMemo, useState } from 'react';
import { api, type RunParameters } from '../../api/client';
import { notifyError } from '../../utils/notify';
import { he } from '../../i18n/he';
import { toCsv } from '../../io/csvExport';
import { downloadText } from '../../io/download';
import { PANEL_COLLAPSE_MS } from '../controls/busy';
import { Disclosure } from '../controls/Disclosure';
import { DISPLAY_YEAR_STEP, paramTable, type ParamSection, type TechGroup } from './paramTables';
import { ParamTableView } from './ParamTableView';

const SECTIONS: ParamSection[] = ['system', 'carbon', 'demand', 'technologies', 'fuels'];
const GROUPS: TechGroup[] = ['all', 'supply', 'endUse', 'import', 'blend'];

/**
 * A collapsible panel with the parameters the model received in the run (saved on the server with the run): system, demand by year, technologies
 * (costs, lifetime, limits...) and fuels. Loaded only when opened, and again when the displayed run changes.
 */
export function RunParametersPanel({ runId }: { runId: string }) {
  const t = he.optimize.params;
  const [opened, setOpened] = useState(false);
  const [params, setParams] = useState<{ id: string; data: RunParameters } | null>(null);
  const [failed, setFailed] = useState(false);
  const [section, setSection] = useState<ParamSection>('technologies');
  const [group, setGroup] = useState<TechGroup>('supply');

  const loaded = params?.id === runId ? params.data : null;
  useEffect(() => {
    if (!opened || loaded) return;
    let live = true;
    setFailed(false);
    api
      .getParameters(runId)
      .then((data) => live && setParams({ id: runId, data }))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [opened, loaded, runId]);

  // Per-year tables show every 5th year; the CSV below has them all
  const table = useMemo(() => (loaded ? paramTable(loaded, section, group, DISPLAY_YEAR_STEP) : null), [loaded, section, group]);

  const csv = () => {
    if (!loaded) return;
    const full = paramTable(loaded, section, group);
    downloadText(`osemosys-parameters-${section}.csv`, toCsv([full.head, ...full.rows.map((r) => r.map((c) => c ?? ''))]), 'text/csv').catch(
      (e) => notifyError(e),
    );
  };

  return (
    <Disclosure label={t.title} opened={opened} onToggle={() => setOpened((o) => !o)} durationMs={PANEL_COLLAPSE_MS}>
      <Text size="xs" c="dimmed" mt={4} mb="xs">
        {t.hint}
      </Text>
      {failed ? (
        <Text size="sm" c="red">
          {t.error}
        </Text>
      ) : !table ? (
        <Group gap="xs">
          <Loader size="xs" />
          <Text size="xs" c="dimmed">
            {t.loading}
          </Text>
        </Group>
      ) : (
        <>
          <Group gap="sm" mb="xs" wrap="wrap">
            <SegmentedControl
              size="xs"
              value={section}
              onChange={(v) => setSection(v as ParamSection)}
              data={SECTIONS.map((s) => ({ value: s, label: t.sections[s] }))}
            />
            {section === 'technologies' && (
              <SegmentedControl
                size="xs"
                value={group}
                onChange={(v) => setGroup(v as TechGroup)}
                data={GROUPS.map((g) => ({ value: g, label: t.groups[g] }))}
              />
            )}
            <Button size="compact-xs" variant="default" onClick={csv} ms="auto">
              {t.csv}
            </Button>
          </Group>
          <ParamTableView table={table} twoLineHead={section === 'technologies'} boldLastRow={section === 'demand'} />
        </>
      )}
    </Disclosure>
  );
}
