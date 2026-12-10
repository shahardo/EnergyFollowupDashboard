import { Group, Text } from '@mantine/core';
import { NEUTRAL_GRAY, sectorColors, sourceColors } from '../charts/palette';
import { SectorIcon } from './SectorIcon';
import { SourceIcon } from './SourceIcon';

/** The icon of a table row: a supply source, a demand sector, or the total row (a sum sign). */
export interface RowIcon {
  kind: 'source' | 'sector' | 'total';
  /** The source or sector key (null: unknown, drawn with the generic glyph and a gray edge). */
  key: string | null;
}

/**
 * A first-column label with the row's line icon in its chart colour and a colour edge, as in the technology table of
 * "model assumptions". The total row has a sum sign and no edge.
 */
export function RowLabel({ icon, label }: { icon: RowIcon; label: string }) {
  const total = icon.kind === 'total';
  const palette = icon.kind === 'source' ? sourceColors : sectorColors;
  const color = (icon.key && palette[icon.key]) || NEUTRAL_GRAY;
  return (
    <Group
      gap={6}
      wrap="nowrap"
      style={{ borderInlineStart: total ? 'none' : `4px solid ${color}`, paddingInlineStart: total ? 0 : 6 }}
    >
      <span style={{ display: 'inline-flex', color: `color-mix(in srgb, ${color} 62%, var(--mantine-color-text))` }}>
        {icon.kind === 'source' ? (
          <SourceIcon sourceKey={icon.key ?? ''} size={18} />
        ) : (
          <SectorIcon sectorKey={total ? '_total' : icon.key} size={18} />
        )}
      </span>
      <Text size="xs" fw={total ? 700 : undefined} span>
        {label}
      </Text>
    </Group>
  );
}
