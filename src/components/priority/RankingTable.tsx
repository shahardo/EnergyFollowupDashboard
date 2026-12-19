import { fromGW, fromPct, toGW, toPct } from '../../model/units';
import { Badge, Group, NumberInput, Progress, Table, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { he } from '../../i18n/he';
import type { IdealResult, StartYearRange } from '../../model/priority';
import { sourceCapacity } from '../../model/supply';
import type { SupplyScenario, TrilemmaScore } from '../../schema';
import { usePriorityStore } from '../../store/priorityStore';
import { useSupplyStore } from '../../store/supplyStore';
import { fmt } from '../../utils/format';
import { colorFor, sourceColors } from '../charts/palette';
import { ItemIcon } from '../controls/ItemIcon';
import { AXIS_COLORS } from './PriorityControls';

interface Props {
  /** The active supply scenario: the names, colours and the existing fleet. */
  scenario: SupplyScenario;
  result: IdealResult;
  scoreOf: (key: string) => TrilemmaScore;
  /** The caps (W). */
  maxPower: Record<string, number | null>;
  /** The effective start-year ranges (after editing). */
  startYears: Record<string, StartYearRange>;
  baseYear: number;
  horizonYear: number;
}

/** The trilemma axes in column order (as in the weights panel). */
const SCORE_AXES = ['sustainability', 'affordability', 'security'] as const;

/** The value of a NumberInput as a number, or null when the field is empty. */
const numOrNull = (v: string | number): number | null => (v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/**
 * The ranking table: one row per channel, by merit. The scores and feasibility are editable (saved in the priority
 * store); the cap and the start years are written to the source in the active supply scenario;
 * At the side: the existing fleet, the power in the horizon year on the ideal curve, and the channel's state (built / retired early / below the threshold).
 */
export function RankingTable({ scenario, result, scoreOf, maxPower, startYears, baseYear, horizonYear }: Props) {
  const setScore = usePriorityStore((s) => s.setScore);
  // The cap and the start years are fields of the active scenario's source, shared with the plan tab and OSeMOSYS.
  const updateSource = useSupplyStore((s) => s.updateSource);
  const setMaxPower = (key: string, power: number | null) => updateSource(key, { maxPower: power ?? undefined });
  const setStartYears = (key: string, range: StartYearRange | null) =>
    updateSource(key, { earliestYear: range?.earliest, realisticYear: range?.realistic });
  const t = he.priority;
  const byKey = new Map(scenario.sources.map((s, i) => [s.key, { s, i }]));
  const idealByKey = new Map(result.scenario.sources.map((s) => [s.key, s]));
  const cell = { size: 'xs' as const, hideControls: true, w: 58, styles: { input: { textAlign: 'center' as const } } };

  return (
    <Table.ScrollContainer minWidth={1040}>
      <Table striped highlightOnHover verticalSpacing={4} horizontalSpacing={6} fz="sm">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>{t.col.rank}</Table.Th>
            <Table.Th>{t.col.channel}</Table.Th>
            <Table.Th miw={130}>{t.col.merit}</Table.Th>
            {SCORE_AXES.map((a) => (
              <Table.Th key={a} c={AXIS_COLORS[a]}>
                {t.col[a]}
              </Table.Th>
            ))}
            <Table.Th c={AXIS_COLORS.feasibility}>{t.col.feasibility}</Table.Th>
            <Table.Th>{t.col.maxGW}</Table.Th>
            <Table.Th>{t.col.start}</Table.Th>
            <Table.Th>{t.col.existing(baseYear)}</Table.Th>
            <Table.Th>{t.col.horizon(horizonYear)}</Table.Th>
            <Table.Th>{t.col.state}</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {result.ranking.map((r, rank) => {
            const entry = byKey.get(r.key);
            if (!entry) return null;
            const { s, i } = entry;
            const score = scoreOf(r.key);
            const ideal = idealByKey.get(r.key);
            // In the table in GW (the display unit); the data is in W.
            const existing = toGW(sourceCapacity(s, baseYear));
            const atHorizon = ideal ? toGW(sourceCapacity(ideal, horizonYear)) : 0;
            const added = toGW(result.added[r.key] ?? 0);
            const state = r.retiring
              ? { color: 'red', text: t.state.retiring }
              : !r.eligible
                ? { color: 'gray', text: t.state.excluded }
                : added > 0.05
                  ? { color: 'teal', text: t.state.built(fmt(added)) }
                  : { color: 'gray', text: t.state.none };
            return (
              <Table.Tr key={r.key} style={r.eligible ? undefined : { opacity: 0.6 }}>
                <Table.Td>{rank + 1}</Table.Td>
                <Table.Td>
                  <Group gap={6} wrap="nowrap">
                    <ItemIcon iconKey={s.key} color={colorFor(sourceColors, s.key, i)} />
                    <Text size="sm" fw={500} style={{ whiteSpace: 'nowrap' }}>
                      {s.label}
                    </Text>
                  </Group>
                </Table.Td>
                <Table.Td>
                  <Group gap={6} wrap="nowrap">
                    <Text size="sm" fw={700} w={28} style={{ direction: 'ltr' }}>
                      {fmt(r.merit, 1)}
                    </Text>
                    <Progress value={r.merit * 10} size="sm" style={{ flex: 1 }} color="teal" aria-hidden />
                  </Group>
                </Table.Td>
                {SCORE_AXES.map((a) => (
                    <Table.Td key={a}>
                      <NumberInput
                        {...cell}
                        aria-label={t.edit(t.col[a], s.label)}
                        min={0}
                        max={10}
                        step={0.5}
                        decimalScale={1}
                        clampBehavior="strict"
                        value={score[a]}
                        onChange={(v) => {
                          const n = numOrNull(v);
                          if (n !== null) setScore(r.key, { [a]: n });
                        }}
                      />
                    </Table.Td>
                  ))}
                <Table.Td>
                  <NumberInput
                    {...cell}
                    aria-label={t.edit(t.col.feasibility, s.label)}
                    min={0}
                    max={100}
                    step={5}
                    decimalScale={0}
                    clampBehavior="strict"
                    value={Math.round(toPct(score.feasibility))}
                    onChange={(v) => {
                      const n = numOrNull(v);
                      if (n !== null) setScore(r.key, { feasibility: fromPct(n) });
                    }}
                  />
                </Table.Td>
                <Table.Td>
                  <NumberInput
                    {...cell}
                    aria-label={t.edit(t.col.maxGW, s.label)}
                    min={0}
                    step={1}
                    decimalScale={1}
                    allowNegative={false}
                    placeholder="∞"
                    value={maxPower[r.key] == null ? '' : toGW(maxPower[r.key]!)}
                    onChange={(v) => {
                      const n = numOrNull(v);
                      setMaxPower(r.key, n === null ? null : fromGW(n));
                    }}
                  />
                </Table.Td>
                <Table.Td>
                  <StartCell
                    label={s.label}
                    range={startYears[r.key]}
                    effective={result.startYear[r.key]}
                    min={baseYear}
                    max={horizonYear}
                    onChange={(range) => setStartYears(r.key, range)}
                  />
                </Table.Td>
                <Table.Td style={{ direction: 'ltr', textAlign: 'right' }}>{fmt(existing)}</Table.Td>
                <Table.Td style={{ direction: 'ltr', textAlign: 'right' }} fw={600}>
                  {fmt(atHorizon)}
                </Table.Td>
                <Table.Td>
                  <Badge size="sm" variant="light" color={state.color} style={{ whiteSpace: 'nowrap' }}>
                    {state.text}
                  </Badge>
                </Table.Td>
              </Table.Tr>
            );
          })}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}

/**
 * A year field: keeps the typed text locally, and updates (onCommit) only when the value is empty or a whole year in range, so
 * one can type digit by digit. When the outside value changes, the field updates.
 */
function YearInput(props: {
  value: number | undefined;
  min: number;
  max: number;
  ariaLabel: string;
  title: string;
  placeholder?: string;
  disabled?: boolean;
  onCommit: (year: number | null) => void;
}) {
  const { value, min, max, onCommit } = props;
  const [text, setText] = useState<string | number>(value ?? '');
  useEffect(() => setText(value ?? ''), [value]);
  return (
    <NumberInput
      size="xs"
      hideControls
      w={54}
      decimalScale={0}
      allowNegative={false}
      styles={{ input: { textAlign: 'center', paddingInline: 2 } }}
      aria-label={props.ariaLabel}
      title={props.title}
      placeholder={props.placeholder}
      disabled={props.disabled}
      value={text}
      onChange={(v) => {
        setText(v);
        const n = numOrNull(v);
        if (n === null) onCommit(null);
        else if (Number.isInteger(n) && n >= min && n <= max) onCommit(n);
      }}
      onBlur={() => setText(value ?? '')}
    />
  );
}

/**
 * The start-year cell: an earliest year and a realistic year to edit, and below them the effective year.
 * Clearing the earliest year removes the limit; an empty realistic year equals the earliest.
 */
function StartCell(props: {
  label: string;
  range: StartYearRange | undefined;
  effective: number | undefined;
  min: number;
  max: number;
  onChange: (range: StartYearRange | null) => void;
}) {
  const { label, range, effective, min, max, onChange } = props;
  const t = he.priority;
  return (
    <div>
      <Group gap={4} wrap="nowrap">
        <YearInput
          value={range?.earliest}
          min={min}
          max={max}
          ariaLabel={t.edit(t.startEarliest, label)}
          title={t.startEarliest}
          placeholder={String(min)}
          onCommit={(n) =>
            onChange(n === null ? null : { earliest: n, realistic: Math.max(n, range?.realistic ?? n) })
          }
        />
        <YearInput
          value={range?.realistic}
          min={min}
          max={max}
          ariaLabel={t.edit(t.startRealistic, label)}
          title={t.startRealistic}
          disabled={!range}
          onCommit={(n) => range && onChange({ ...range, realistic: n ?? range.earliest })}
        />
      </Group>
      <Text size="xs" c="dimmed" mt={2}>
        {effective !== undefined ? t.startEffective(effective) : t.startNone}
      </Text>
    </div>
  );
}
