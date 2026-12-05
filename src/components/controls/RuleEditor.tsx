import { Badge, Button, Group, NumberInput, SegmentedControl, SimpleGrid, Stack, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import { he } from '../../i18n/he';
import { smooth } from '../../model/rules';
import { fromGW, toGW } from '../../model/units';
import type { SourceRule, SupplySource } from '../../schema';
import { numOr } from './inputs';

interface Props {
  source: SupplySource;
  /** The rule fields to patch (the channel goes to rule mode and its curve is rewritten from the rule). */
  onRule: (patch: Partial<SourceRule>) => void;
  onAttach: () => void;
  onDetach: () => void;
  /** The points editor (the six-year anchor sliders), shown in points mode. */
  points: ReactNode;
}

/** The ramp factor of the first year: how much of `rate` counts in the start year. */
const firstYearFactor = (r: SourceRule) => (r.rampYears > 0 ? smooth(1 / r.rampYears) : 1);

/**
 * The "מסלול" tab of a channel: a switch between the build-out rule (start year, capacity at the end of the start year,
 * yearly addition, ramp, total) and the stored points. Editing a point detaches the channel from its rule ("מותאם");
 * "החל כלל מחדש" attaches it again. A residual channel (gas) has no rule: the amount is computed to fill what is left.
 */
export function RuleEditor({ source, onRule, onAttach, onDetach, points }: Props) {
  const t = he.supply.rule;
  const rule = source.rule;

  if (rule?.mode === 'residual') {
    return (
      <Stack gap="xs">
        <Text size="xs" c="dimmed">
          {t.residualNote}
        </Text>
        {points}
      </Stack>
    );
  }

  const attached = rule?.mode === 'rule';
  const edited = !attached && rule !== undefined;
  /** The capacity added in the start year, as the user thinks of it: `initial` plus the first year's share of `rate`. */
  const endOfStart = rule ? rule.initial + rule.rate * firstYearFactor(rule) : 0;

  const field = (label: string, value: number | '', onChange: (v: number | undefined) => void, opts: object = {}) => (
    <NumberInput
      size="xs"
      label={label}
      value={value}
      onChange={(v) => onChange(typeof v === 'number' ? v : undefined)}
      {...opts}
    />
  );

  return (
    <Stack gap="xs">
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <SegmentedControl
          size="xs"
          aria-label={t.modeLabel}
          value={attached ? 'rule' : 'points'}
          onChange={(v) => (v === 'rule' ? onAttach() : onDetach())}
          data={[
            { value: 'rule', label: t.rule },
            { value: 'points', label: t.points },
          ]}
        />
        {edited && (
          <Badge variant="light" color="orange" title={t.detachedNote}>
            {t.edited}
          </Badge>
        )}
        {edited && (
          <Button size="compact-xs" variant="light" onClick={onAttach}>
            {t.reapply}
          </Button>
        )}
      </Group>
      {attached && rule ? (
        <>
          <Text size="xs" c="dimmed">
            {t.attachedNote}
          </Text>
          <SimpleGrid cols={2} spacing="xs" verticalSpacing={4}>
            {field(t.start, rule.start, (v) => v !== undefined && onRule({ start: Math.round(v) }), {
              allowDecimal: false,
              min: 1900,
              max: 2100,
            })}
            {field(
              t.initial,
              Number(toGW(endOfStart).toFixed(3)),
              (v) => v !== undefined && onRule({ initial: Math.max(0, fromGW(v) - rule.rate * firstYearFactor(rule)) }),
              { min: 0, step: 0.1, decimalScale: 3 },
            )}
            {field(t.rate, Number(toGW(rule.rate).toFixed(3)), (v) => v !== undefined && onRule({ rate: fromGW(Math.max(0, v)) }), {
              min: 0,
              step: 0.1,
              decimalScale: 3,
            })}
            {field(t.rampYears, rule.rampYears, (v) => v !== undefined && onRule({ rampYears: Math.max(0, Math.round(v)) }), {
              allowDecimal: false,
              min: 0,
              max: 30,
            })}
            <NumberInput
              size="xs"
              label={t.total}
              placeholder={t.noTotal}
              min={0}
              step={0.5}
              decimalScale={2}
              value={rule.total === undefined ? '' : toGW(rule.total)}
              onChange={(v) => onRule({ total: typeof v === 'number' ? fromGW(Math.max(0, numOr(v, 0))) : undefined })}
            />
          </SimpleGrid>
        </>
      ) : (
        points
      )}
    </Stack>
  );
}
