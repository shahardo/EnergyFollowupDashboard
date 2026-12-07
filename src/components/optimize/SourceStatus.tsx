import { Badge, Button, Group } from '@mantine/core';
import { he } from '../../i18n/he';
import { toGW } from '../../model/units';
import type { SupplySource } from '../../schema';
import { fmt } from '../../utils/format';

interface Props {
  source: SupplySource;
  baseYear: number;
  /** Shows an "enable" button next to the "off" chip. */
  onEnable?: () => void;
}

/**
 * Why a source is or isn't available to the solver, as chips: off (with an enable button), starts later than the base
 * year, capped, zero cap, zero build rate. Shared by the technology table and the plan tab's gear header.
 */
export function SourceStatus({ source, baseYear, onEnable }: Props) {
  const c = he.assumptions.chips;
  const chips: { key: string; text: string; color: string }[] = [];
  if (!source.enabled) chips.push({ key: 'off', text: c.off, color: 'red' });
  if (source.earliestYear !== undefined && source.earliestYear > baseYear) {
    chips.push({ key: 'starts', text: c.starts(source.earliestYear), color: 'blue' });
  }
  if (source.maxPower !== undefined) {
    chips.push(
      source.maxPower === 0
        ? { key: 'cap', text: c.cap0, color: 'red' }
        : { key: 'cap', text: c.cap(fmt(toGW(source.maxPower), 1)), color: 'gray' },
    );
  }
  if (source.maxBuildRate === 0) chips.push({ key: 'rate', text: c.rate0, color: 'red' });
  return (
    <Group gap={4} wrap="wrap">
      {chips.map((x) => (
        <Badge key={x.key} size="xs" variant="light" color={x.color} style={{ direction: 'rtl' }}>
          {x.text}
        </Badge>
      ))}
      {!source.enabled && onEnable && (
        <Button size="compact-xs" variant="subtle" onClick={onEnable}>
          {c.enable}
        </Button>
      )}
    </Group>
  );
}
