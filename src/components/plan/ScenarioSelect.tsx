import { Group, Select, Text } from '@mantine/core';
import { useMemo } from 'react';
import { textWidth } from '../charts/echartsCore';
import { withBusyCursor } from '../controls/busy';
import { ScenarioSwatch } from './ScenarioSwatch';

interface Props<P extends string> {
  id: string;
  ariaLabel: string;
  value: P;
  /** The scenarios, in menu order. */
  presets: readonly P[];
  /** A name and description for each scenario. */
  labels: Record<P, { label: string; desc: string }>;
  /** The LED colour of each scenario. */
  colors: Record<string, string>;
  onChange: (p: P) => void;
}

/** The select's font size (size="xs") and the fixed room for padding and the swatch, to compute its width from the text. */
const SELECT_FONT_SIZE = 12;
const SELECT_CHROME = 40 + 10;
/** Extra space between the swatch and the select's edge (the text moves with it). */
const SWATCH_INSET = 7;
/** The open list is wider than the closed select: it also shows each scenario's description. */
const DROPDOWN_WIDTH = 260;

/**
 * The ready-made scenario selector in the chart card's title row: instead of the arrow, an LED in the scenario's colour;
 * each row in the list has the name, the description and the LED.
 */
export function ScenarioSelect<P extends string>({ id, ariaLabel, value, presets, labels, colors, onChange }: Props<P>) {
  // As narrow as its longest name needs, so the chart card's buttons stay on the title row.
  const width = useMemo(
    () => Math.max(...presets.map((p) => textWidth(labels[p].label, SELECT_FONT_SIZE))) + SELECT_CHROME,
    [presets, labels],
  );
  return (
    <Select
      id={id}
      size="xs"
      w={{ base: '100%', xs: width }}
      comboboxProps={{ width: DROPDOWN_WIDTH }}
      aria-label={ariaLabel}
      allowDeselect={false}
      checkIconPosition="right"
      rightSection={
        <span style={{ display: 'flex', justifyContent: 'flex-end', width: '100%', paddingInlineEnd: SWATCH_INSET }}>
          <ScenarioSwatch color={colors[value]!} />
        </span>
      }
      rightSectionWidth={26 + SWATCH_INSET + 2}
      rightSectionPointerEvents="none"
      value={value}
      onChange={(v) => v && withBusyCursor(() => onChange(v as P))}
      data={presets.map((p) => ({ value: p, label: labels[p].label }))}
      renderOption={({ option }) => (
        <Group gap={10} wrap="nowrap" align="flex-start" justify="space-between" w="100%">
          <div>
            <Text size="sm">{option.label}</Text>
            <Text size="xs" c="dimmed">
              {labels[option.value as P].desc}
            </Text>
          </div>
          <span style={{ marginTop: 6 }}>
            <ScenarioSwatch color={colors[option.value]!} />
          </span>
        </Group>
      )}
    />
  );
}
