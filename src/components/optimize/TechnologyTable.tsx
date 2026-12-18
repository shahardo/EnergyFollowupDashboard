import { Box, Checkbox, Chip, Group, NumberInput, Select, Stack, Table, Text, Tooltip } from '@mantine/core';
import { useMemo, useState, type ReactNode } from 'react';
import { sourceColors } from '../charts/palette';
import { categoryOf, sourceCategories } from '../../data/catalog';
import { he } from '../../i18n/he';
import { capexAt, type LcoeRow } from '../../model/lcoe';
import { clamp } from '../../model/math';
import { fromPct, toGW, toPct, toUsdPerMWh, toUsdPerTonne, W_PER_KW } from '../../model/units';
import { ECONOMICS_LIMITS, type SupplySource } from '../../schema';
import { useDemandStore } from '../../store/demandStore';
import { useSupplyStore } from '../../store/supplyStore';
import { useUiStore } from '../../store/uiStore';
import { useLcoe } from '../../store/useLcoe';
import { fmt } from '../../utils/format';
import { SourceIcon } from './SourceIcon';
import { SourceStatus } from './SourceStatus';

const MWH = toUsdPerMWh(1);

type NumField = 'capitalCost' | 'fixedCost' | 'variableCost' | 'operatingLife' | 'earliestYear' | 'capacityFactor' | 'capacityCredit' | 'maxPower' | 'maxBuildRate';

/** Categories this table folds into "other": the long-lead firm sources it lists together with the waste plant. */
const FOLDED_INTO_OTHER = new Set(['nuclear', 'fusion', 'geothermal']);

/** The table's group of a source: its catalogue category, except that nuclear, fusion and geothermal are under "other". */
const tableCategory = (key: string): string => {
  const cat = categoryOf(key);
  return FOLDED_INTO_OTHER.has(cat) ? 'other' : cat;
};

/** How a field is shown: display = SI × scale; `integer` for years. */
const FIELDS: Record<NumField, { scale: number; integer?: boolean; max?: number; step: number; decimals: number }> = {
  earliestYear: { scale: 1, integer: true, step: 1, decimals: 0 },
  capitalCost: { scale: W_PER_KW, step: 50, decimals: 0 },
  fixedCost: { scale: W_PER_KW, step: 1, decimals: 1 },
  variableCost: { scale: MWH, step: 0.5, decimals: 1 },
  operatingLife: { scale: 1, integer: true, step: 1, decimals: 0 },
  capacityFactor: { scale: 100, step: 1, decimals: 0, max: 100 },
  capacityCredit: { scale: 100, step: 5, decimals: 0, max: 100 },
  maxPower: { scale: toGW(1), step: 0.5, decimals: 1 },
  maxBuildRate: { scale: toGW(1), step: 0.1, decimals: 1 },
};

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
  const lcoeYear = useUiStore((s) => s.lcoeYear);
  const setLcoeYear = useUiStore((s) => s.setLcoeYear);
  const [longLead, setLongLead] = useState(false);
  const max = Math.max(1, ...rows.map((r) => r.lcoe ?? 0));

  // The build years the LCOE can be shown for: every 5 years after the base year, and the horizon.
  const yearOptions = useMemo(() => {
    const years = [];
    for (let y = baseYear + 5; y < horizonYear; y += 5) years.push(y);
    years.push(horizonYear);
    return [{ value: '', label: t.lcoeYear.earliest }, ...years.map((y) => ({ value: String(y), label: String(y) }))];
  }, [baseYear, horizonYear, t.lcoeYear.earliest]);

  const groups = useMemo(() => {
    const order = sourceCategories.map((c) => c.key);
    const visible = supply.sources.filter((s) => !longLead || s.earliestYear !== undefined);
    return order
      .map((cat) => ({ cat, sources: visible.filter((s) => tableCategory(s.key) === cat) }))
      .filter((g) => g.sources.length > 0);
  }, [supply.sources, longLead]);

  const cell = (s: SupplySource, field: NumField, w = 66): ReactNode => {
    const f = FIELDS[field];
    const v = s[field];
    return (
      <NumberInput
        size="xs"
        w={w}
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

  /**
   * The capital-cost trend (% per year, signed) or its floor (% of the starting cost). Both are saved in the scenario
   * as fractions; emptying the field stores 0 (no trend / no floor), so a catalogue default cannot come back on reload.
   */
  const trendCell = (s: SupplySource, field: 'capexTrend' | 'capexFloor'): ReactNode => {
    const v = s[field] ?? 0;
    const input = (
      <NumberInput
        size="xs"
        w={field === 'capexTrend' ? 58 : 52}
        hideControls
        min={field === 'capexTrend' ? toPct(ECONOMICS_LIMITS.capexTrend.min) : 0}
        max={field === 'capexTrend' ? toPct(ECONOMICS_LIMITS.capexTrend.max) : 100}
        step={field === 'capexTrend' ? 0.5 : 5}
        decimalScale={1}
        aria-label={`${s.label} ${t.columns[field]}`}
        style={{ direction: 'ltr' }}
        value={Number(toPct(v).toPrecision(6))}
        onChange={(x) => updateSource(s.key, { [field]: typeof x === 'number' ? fromPct(x) : 0 })}
      />
    );
    if (field !== 'capexTrend' || !s.capexTrend || !s.capitalCost) return input;
    // What the trend does: the CAPEX of a plant built in the horizon year
    const atHorizon = capexAt(s, horizonYear, baseYear) * W_PER_KW;
    return <Tooltip label={t.capexTrend.atYear(horizonYear, fmt(atHorizon, 0))}>{input}</Tooltip>;
  };

  const head = (k: keyof typeof t.columns) => (
    <Table.Th key={k} style={{ whiteSpace: 'nowrap', fontSize: 11, textAlign: 'center' }}>
      {k === 'capexTrend' || k === 'capexFloor' ? (
        <Tooltip label={k === 'capexTrend' ? t.capexTrend.hint : t.capexTrend.floorHint} multiline w={240}>
          <span>{t.columns[k]}</span>
        </Tooltip>
      ) : (
        t.columns[k]
      )}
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
      <Group gap="md" align="center">
        <Chip size="xs" checked={longLead} onChange={setLongLead} variant="light">
          {t.longLead}
        </Chip>
        <Tooltip label={t.lcoeYear.hint} multiline w={260}>
          <Group gap={6} wrap="nowrap">
            <Text size="xs">{t.lcoeYear.label}</Text>
            <Select
              size="xs"
              w={170}
              allowDeselect={false}
              data={yearOptions}
              value={lcoeYear === null ? '' : String(lcoeYear)}
              onChange={(v) => setLcoeYear(v ? Number(v) : null)}
              aria-label={t.lcoeYear.label}
            />
          </Group>
        </Tooltip>
      </Group>
      <Box style={{ overflow: 'auto', maxHeight: 520 }}>
        <Table withRowBorders verticalSpacing={2} horizontalSpacing={6} stickyHeader style={{ minWidth: 1180 }}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th style={{ position: 'sticky', right: 0, zIndex: 2, background: 'var(--mantine-color-body)', fontSize: 11 }}>
                {t.columns.source}
              </Table.Th>
              {head('enabled')}
              {head('earliestYear')}
              {head('capitalCost')}
              {head('capexTrend')}
              {head('capexFloor')}
              {head('fixedCost')}
              {head('variableCost')}
              {head('operatingLife')}
              {head('capacityFactor')}
              {head('capacityCredit')}
              {head('maxPower')}
              {head('maxBuildRate')}
              {head('lcoe')}
              {head('running')}
              {head('breakEven')}
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {groups.map((g) => [
              <Table.Tr key={`cat-${g.cat}`}>
                <Table.Td colSpan={17} style={{ background: 'var(--mantine-color-gray-0)' }}>
                  <Text size="xs" fw={600} c="dimmed">
                    {he.groups.categories[g.cat] ?? g.cat}
                  </Text>
                </Table.Td>
              </Table.Tr>,
              ...g.sources.map((s) => {
                const row = byKey.get(s.key)!;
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
                    <Table.Td>{cell(s, 'earliestYear', 62)}</Table.Td>
                    <Table.Td>{cell(s, 'capitalCost')}</Table.Td>
                    <Table.Td>{trendCell(s, 'capexTrend')}</Table.Td>
                    <Table.Td>{trendCell(s, 'capexFloor')}</Table.Td>
                    <Table.Td>{cell(s, 'fixedCost', 58)}</Table.Td>
                    <Table.Td>{cell(s, 'variableCost', 58)}</Table.Td>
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
