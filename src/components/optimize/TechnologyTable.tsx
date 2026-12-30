import { Box, Checkbox, Chip, Group, NumberInput, Stack, Table, Text, Tooltip } from '@mantine/core';
import { useMemo, useState, type ReactNode } from 'react';
import { sourceColors } from '../charts/palette';
import { categoryOf, sourceCategories } from '../../data/catalog';
import { TECH_FIELDS, type TechField as NumField } from '../../data/technologyFields';
import { he } from '../../i18n/he';
import { clamp } from '../../model/math';
import { interpolateCapacity, setInitialPower } from '../../model/supply';
import { fromGW, toGW, toUsdPerTonne } from '../../model/units';
import type { SupplySource } from '../../schema';
import { useSupplyStore } from '../../store/supplyStore';
import { useDemandStore } from '../../store/demandStore';
import { useLcoe } from '../../store/useLcoe';
import { fmt } from '../../utils/format';
import { SourceIcon } from './SourceIcon';
import { SourceStatus } from './SourceStatus';
import type { LcoeRow } from '../../model/lcoe';

/** Categories this table folds into "other": the long-lead firm sources it lists together with the waste plant. */
const FOLDED_INTO_OTHER = new Set(['nuclear', 'fusion', 'geothermal']);

/** The table's group of a source: its catalogue category, except that nuclear, fusion and geothermal are under "other". */
const tableCategory = (key: string): string => {
  const cat = categoryOf(key);
  return FOLDED_INTO_OTHER.has(cat) ? 'other' : cat;
};

/** The narrow columns' width (px): the two cost columns whose headings wrap to three lines. */
const NARROW_W = 56;
/** Input widths (px) of the compact numeric columns; their headings are `HEAD_PAD` wider (the cell's side padding). */
const INITIAL_W = 52;
const START_W = 46;
const CAPEX_W = 52;
const OPEX_W = 46;
const HEAD_PAD = 8;
/** Mantine input styles with less side padding, so a 4-digit value still fits a narrow field. */
const COMPACT_INPUT = { input: { paddingInline: 6 } };

/** The LCOE cell: a bar scaled to the table's range, the number, and a tooltip with the parts and the break-even price. */
function LcoeCell({ row, max }: { row: LcoeRow; max: number }) {
  const t = he.assumptions;
  if (row.unavailable) {
    return (
      <Tooltip label={row.unavailable === 'noEnergy' ? t.noEnergy : t.needsElectricity}>
        <Text size="xs" c="dimmed" ta="center">
          —
        </Text>
      </Tooltip>
    );
  }
  const parts = row.parts!;
  const label = (
    <Stack gap={0} style={{ direction: 'rtl' }}>
      <Text size="xs">{t.lcoeBasis(row.buildYear, `${fmt(row.cf * 100, 0)}%`)}</Text>
      {(['capex', 'fixed', 'variable', 'fuel', 'carbon'] as const).map((k) => (
        <Text key={k} size="xs">
          {t.parts[k]}: <span style={{ direction: 'ltr', unicodeBidi: 'isolate' }}>{fmt(parts[k], 1)}</span>
        </Text>
      ))}
      {row.breakEven !== undefined && row.breakEven > 0 && (
        <Text size="xs" fw={600}>
          {t.breakEven(fmt(toUsdPerTonne(row.breakEven), 0))}
        </Text>
      )}
    </Stack>
  );
  return (
    <Tooltip label={label} multiline>
      <Box style={{ position: 'relative', minWidth: 90 }}>
        <Box
          style={{
            position: 'absolute',
            insetBlock: 2,
            insetInlineStart: 0,
            width: `${clamp((row.lcoe! / max) * 100, 0, 100)}%`,
            background: 'var(--mantine-color-blue-1)',
            borderRadius: 3,
          }}
        />
        <Text size="xs" fw={600} ta="center" style={{ position: 'relative', direction: 'ltr' }}>
          {fmt(row.lcoe!, 0)}
        </Text>
      </Box>
    </Tooltip>
  );
}

/** The carbon price ($/t) from which the source is no costlier than the cheapest firm emitting one: 0, a price, or never. */
function BreakEvenCell({ row }: { row: LcoeRow }) {
  const t = he.assumptions;
  if (row.lcoe === undefined) return <Text size="xs" c="dimmed" ta="center">—</Text>;
  if (row.breakEven === undefined) {
    return (
      <Tooltip label={t.breakEvenNever} multiline w={220}>
        <Text size="xs" c="dimmed" ta="center">
          —
        </Text>
      </Tooltip>
    );
  }
  return (
    <Text size="xs" ta="center" fw={row.breakEven > 0 ? 600 : 400} c={row.breakEven > 0 ? undefined : 'dimmed'} style={{ direction: 'ltr' }}>
      {fmt(toUsdPerTonne(row.breakEven), 0)}
    </Text>
  );
}

/**
 * The supply sources of the active scenario in one table: on/off, start year, economics, caps, status chips, and the
 * computed LCOE and running cost at the system's sample assumptions. Edits write the same source fields as the plan
 * tab's gear (`supplyStore.updateSource`), so there is no second copy of any value.
 */
export function TechnologyTable() {
  const t = he.assumptions;
  const supply = useSupplyStore((s) => s.scenario);
  const updateSource = useSupplyStore((s) => s.updateSource);
  const { byKey, rows, baseYear } = useLcoe();
  const horizonYear = useDemandStore((s) => s.scenario.horizonYear);
  const [longLead, setLongLead] = useState(false);
  const max = Math.max(1, ...rows.map((r) => r.lcoe ?? 0));

  const groups = useMemo(() => {
    const order = sourceCategories.map((c) => c.key);
    const visible = supply.sources.filter((s) => !longLead || s.earliestYear !== undefined);
    return order
      .map((cat) => ({ cat, sources: visible.filter((s) => tableCategory(s.key) === cat) }))
      .filter((g) => g.sources.length > 0);
  }, [supply.sources, longLead]);

  const cell = (s: SupplySource, field: NumField, w = 66, compact = false): ReactNode => {
    const f = TECH_FIELDS[field];
    const v = s[field];
    return (
      <NumberInput
        size="xs"
        w={w}
        styles={compact ? COMPACT_INPUT : undefined}
        hideControls
        min={0}
        max={f.max}
        step={f.step}
        decimalScale={f.decimals}
        allowDecimal={!f.integer}
        aria-label={`${s.label} ${t.columns[field]}`}
        style={{ direction: 'ltr' }}
        value={v === undefined ? '' : Number((v * f.scale).toPrecision(6))}
        onChange={(x) => {
          if (typeof x !== 'number') {
            if (field === 'earliestYear' || field === 'maxPower' || field === 'maxBuildRate') updateSource(s.key, { [field]: undefined });
            return;
          }
          const si = f.integer ? Math.round(x) : Math.max(0, x) / f.scale;
          updateSource(s.key, { [field]: field === 'capacityFactor' || field === 'capacityCredit' ? clamp(si, 0, 1) : si });
        }}
      />
    );
  };

  /** A column heading: the name may wrap (up to three lines, so a column can be narrow), the unit sits on its own line below. */
  const head = (k: keyof typeof t.columns, width?: number) => (
    <Table.Th
      key={k}
      style={{ fontSize: 11, textAlign: 'center', verticalAlign: 'bottom', lineHeight: 1.25, width, minWidth: width }}
    >
      {t.columns[k]}
      {t.columnUnits[k] && (
        <>
          <br />
          <span style={{ direction: 'ltr', unicodeBidi: 'isolate', display: 'inline-block', fontWeight: 400 }}>
            {t.columnUnits[k]}
          </span>
        </>
      )}
    </Table.Th>
  );

  return (
    <Stack gap="xs">
      <Chip size="xs" checked={longLead} onChange={setLongLead} variant="light">
        {t.longLead}
      </Chip>
      <Box style={{ overflow: 'auto', maxHeight: 520 }}>
        <Table withRowBorders verticalSpacing={2} horizontalSpacing={6} stickyHeader style={{ width: 'max-content' }}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th style={{ position: 'sticky', right: 0, zIndex: 2, background: 'var(--mantine-color-body)', fontSize: 11 }}>
                {t.columns.source}
              </Table.Th>
              {head('enabled')}
              {head('initialPower', INITIAL_W + HEAD_PAD)}
              {head('earliestYear', START_W + HEAD_PAD)}
              {head('capitalCost', CAPEX_W + HEAD_PAD)}
              {head('fixedCost', OPEX_W + HEAD_PAD)}
              {head('variableCost', OPEX_W + HEAD_PAD)}
              {head('operatingLife')}
              {head('capacityFactor')}
              {head('capacityCredit', 60)}
              {head('maxPower')}
              {head('maxBuildRate')}
              {head('lcoe')}
              {head('running', NARROW_W)}
              {head('breakEven', NARROW_W)}
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {groups.map((g) => [
              <Table.Tr key={`cat-${g.cat}`}>
                <Table.Td colSpan={16} style={{ background: 'var(--surface-sunken)' }}>
                  <Text size="xs" fw={600} c="dimmed">
                    {he.groups.categories[g.cat] ?? g.cat}
                  </Text>
                </Table.Td>
              </Table.Tr>,
              ...g.sources.map((s) => {
                const row = byKey.get(s.key)!;
                /** The fleet in the base year (W), whether or not the source is on. */
                const initial = interpolateCapacity(s.capacity, baseYear);
                return (
                  <Table.Tr key={s.key} style={{ opacity: s.enabled ? 1 : 0.6 }}>
                    <Table.Td style={{ position: 'sticky', right: 0, zIndex: 1, background: 'var(--mantine-color-body)', whiteSpace: 'nowrap' }}>
                      <Group
                        gap={6}
                        wrap="nowrap"
                        style={{ borderInlineStart: `4px solid ${sourceColors[s.key] ?? '#888'}`, paddingInlineStart: 6 }}
                      >
                        <span
                          style={{
                            display: 'inline-flex',
                            color: `color-mix(in srgb, ${sourceColors[s.key] ?? '#888'} 62%, var(--mantine-color-text))`,
                          }}
                        >
                          <SourceIcon sourceKey={s.key} size={18} />
                        </span>
                        <Text size="xs">{s.label}</Text>
                      </Group>
                    </Table.Td>
                    <Table.Td>
                      <Checkbox
                        size="xs"
                        checked={s.enabled}
                        aria-label={`${s.label} ${t.columns.enabled}`}
                        onChange={(e) => updateSource(s.key, { enabled: e.currentTarget.checked })}
                      />
                    </Table.Td>
                    <Table.Td>
                      <NumberInput
                        size="xs"
                        w={INITIAL_W}
                        styles={COMPACT_INPUT}
                        hideControls
                        min={0}
                        step={0.1}
                        decimalScale={3}
                        aria-label={`${s.label} ${t.columns.initialPower}`}
                        style={{ direction: 'ltr' }}
                        value={Number(toGW(initial).toPrecision(6))}
                        onChange={(x) => {
                          if (typeof x !== 'number') return;
                          updateSource(s.key, { capacity: setInitialPower(s.capacity, baseYear, horizonYear, fromGW(Math.max(0, x))) });
                        }}
                      />
                    </Table.Td>
                    <Table.Td>{cell(s, 'earliestYear', START_W, true)}</Table.Td>
                    <Table.Td>{cell(s, 'capitalCost', CAPEX_W, true)}</Table.Td>
                    <Table.Td>{cell(s, 'fixedCost', OPEX_W, true)}</Table.Td>
                    <Table.Td>{cell(s, 'variableCost', OPEX_W, true)}</Table.Td>
                    <Table.Td>{cell(s, 'operatingLife', 48)}</Table.Td>
                    <Table.Td>{cell(s, 'capacityFactor', 52)}</Table.Td>
                    <Table.Td>{cell(s, 'capacityCredit', 52)}</Table.Td>
                    <Table.Td>{cell(s, 'maxPower', 58)}</Table.Td>
                    <Table.Td>{cell(s, 'maxBuildRate', 58)}</Table.Td>
                    <Table.Td style={{ opacity: s.enabled ? 1 : 0.55 }}>
                      <LcoeCell row={row} max={max} />
                    </Table.Td>
                    <Table.Td>
                      <Text size="xs" ta="center" style={{ direction: 'ltr' }} c={row.running === undefined ? 'dimmed' : undefined}>
                        {row.running === undefined ? '—' : fmt(row.running, 0)}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <BreakEvenCell row={row} />
                    </Table.Td>
                    <Table.Td>
                      <SourceStatus source={s} baseYear={baseYear} />
                    </Table.Td>
                  </Table.Tr>
                );
              }),
            ])}
          </Table.Tbody>
        </Table>
      </Box>
    </Stack>
  );
}
