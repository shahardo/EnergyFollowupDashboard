import { Box, Button, Group, Loader, SegmentedControl, Table, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useEffect, useMemo, useState } from 'react';
import { api, type RunParameters } from '../../api/client';
import { he } from '../../i18n/he';
import { toCsv } from '../../io/csvExport';
import { downloadText } from '../../io/download';
import { Disclosure } from '../controls/Disclosure';
import { cellText, DISPLAY_YEAR_STEP, paramTable, type Cell, type ParamSection, type TechGroup } from './paramTables';
import { RowLabel } from './RowLabel';

const SECTIONS: ParamSection[] = ['system', 'carbon', 'demand', 'technologies', 'fuels'];
const GROUPS: TechGroup[] = ['all', 'supply', 'endUse', 'import', 'blend'];
/** The sticky first column (RTL: pinned to the right edge), as in the technology table. */
const FIRST_COLUMN = { position: 'sticky', right: 0, zIndex: 1, background: 'var(--mantine-color-body)' } as const;
/** A title on two lines: the unit in parentheses goes below the name ("עלות הון ($/kW)" → "עלות הון" / "($/kW)"). */
const twoLines = (h: string) => h.replace(' (', '\n(');
/** Numbers and ids (no Hebrew) are written left to right, and stay right-aligned like the rest of the column. */
const isLtr = (c: Cell) => c !== null && (typeof c === 'number' || !/[\u0590-\u05FF]/.test(c));

/**
 * פאנל מתקפל עם הפרמטרים שהמודל קיבל בהרצה (נשמרים בשרת עם ההרצה): מערכת, ביקוש לפי שנה, טכנולוגיות
 * (עלויות, אורך חיים, גבולות...) ודלקים. נטען רק כשנפתח, ושוב כשההרצה המוצגת מתחלפת.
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
      (e) => notifications.show({ color: 'red', message: e instanceof Error ? e.message : String(e) }),
    );
  };

  return (
    <Disclosure label={t.title} opened={opened} onToggle={() => setOpened((o) => !o)}>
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
          {/* The same table style as the technology table in "model assumptions": row borders only, small headers,
              a sticky first column. Texts and values are right-aligned, and the table is only as wide as its content
              (a small table doesn't stretch across the page). */}
          <Box style={{ overflow: 'auto', maxHeight: 460 }}>
            <Table withRowBorders verticalSpacing={2} horizontalSpacing={6} stickyHeader style={{ width: 'max-content' }}>
              <Table.Thead>
                <Table.Tr>
                  {table.head.map((h, i) => (
                    <Table.Th
                      key={i}
                      style={{
                        // The technologies table has many columns: its titles take two lines (the unit goes below the name)
                        whiteSpace: section === 'technologies' ? 'pre-line' : 'nowrap',
                        fontSize: 11,
                        textAlign: 'right',
                        verticalAlign: 'bottom',
                        minWidth: i === 0 ? 120 : 56,
                        ...(i === 0 ? FIRST_COLUMN : {}),
                        ...(i === 0 ? { zIndex: 2 } : {}),
                      }}
                    >
                      {section === 'technologies' ? twoLines(h) : h}
                    </Table.Th>
                  ))}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {table.rows.map((row, r) => (
                  <Table.Tr key={r} fw={section === 'demand' && r === table.rows.length - 1 ? 700 : undefined}>
                    {row.map((c, i) => (
                      <Table.Td
                        key={i}
                        fz="xs"
                        style={{
                          whiteSpace: 'nowrap',
                          textAlign: 'right',
                          ...(i === 0 ? FIRST_COLUMN : {}),
                          ...(isLtr(c) ? { direction: 'ltr' } : {}),
                        }}
                      >
                        {i === 0 && table.rowIcons ? (
                          <RowLabel icon={table.rowIcons[r]} label={cellText(c)} />
                        ) : (
                          cellText(c)
                        )}
                      </Table.Td>
                    ))}
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Box>
        </>
      )}
    </Disclosure>
  );
}
