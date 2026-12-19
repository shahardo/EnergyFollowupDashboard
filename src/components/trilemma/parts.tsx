// Parts shared by the trilemma box (TrilemmaCard) and the pyramid box (PyramidCard).
import { Group, Text } from '@mantine/core';
import { he } from '../../i18n/he';
import { TRILEMMA_AXES, trilemmaMean, type TrilemmaAxis, type TrilemmaScore } from '../../model/trilemma';
import { ItemIcon } from '../controls/ItemIcon';
import classes from './trilemma.module.css';

/** The grid levels: triangles at 25%, 50%, 75% and 100% of the maximum score. */
export const GRID = [2.5, 5, 7.5, 10];

/** Screen points → the points attribute of an SVG polygon. */
export const pts = (p: [number, number][]) => p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

/** The line of a grid level: the outer triangle is solid and thicker, the rest dashed. */
export const gridStroke = (g: number) => ({
  stroke: 'var(--grid-line)',
  strokeWidth: g === 10 ? 1.2 : 0.8,
  strokeDasharray: g === 10 ? undefined : '3 3',
});

/** The line of an axis from the centre to the outer vertex. */
export const AXIS_STROKE = { stroke: 'var(--grid-line)', strokeWidth: 0.8 };

/** A description of the scores for a screen reader: "security 7, price 8, sustainability 4". */
export const scoreSummary = (score: TrilemmaScore) =>
  TRILEMMA_AXES.map((ax) => `${he.trilemma.axes[ax]} ${score[ax]}`).join(', ');

/**
 * The title row of a box: a colour square and the channel name, and on the other side the weighted score (the mean of the three axes).
 * Without scoreColor the score is a fixed near-black gray.
 */
export function CardHeader({
  label,
  iconKey,
  score,
  color,
  titleColor,
  scoreColor,
}: {
  label: string;
  /** The channel's icon key (the source key). */
  iconKey?: string;
  score: TrilemmaScore;
  color: string;
  titleColor?: string;
  scoreColor?: string;
}) {
  return (
    <Group gap={8} wrap="nowrap" mb={2} justify="space-between">
      <Group gap={8} wrap="nowrap" style={{ minWidth: 0 }}>
        <ItemIcon iconKey={iconKey} color={color} />
        <Text fw={600} size="sm" lineClamp={1} title={label} c={titleColor}>
          {label}
        </Text>
      </Group>
      <Text
        fw={700}
        fz={20}
        lh={1}
        c={scoreColor}
        className={scoreColor ? undefined : classes.score}
        style={{ direction: 'ltr' }}
      >
        {trilemmaMean(score).toFixed(1)}
      </Text>
    </Group>
  );
}

/** A halo in the background colour around text drawn over shapes. */
export const HALO = {
  stroke: 'var(--mantine-color-body)',
  strokeWidth: 3,
  strokeLinejoin: 'round' as const,
  paintOrder: 'stroke' as const,
};

/** An axis label in SVG: the axis name and its score, with an explanation on hover. */
export function AxisLabel({
  axis,
  value,
  x,
  y,
  anchor,
  halo,
}: {
  axis: TrilemmaAxis;
  value: number;
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
  halo?: boolean;
}) {
  const t = he.trilemma;
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      fontSize={11}
      fill="var(--mantine-color-dimmed)"
      style={{ direction: 'ltr', unicodeBidi: 'plaintext' }}
      {...(halo ? HALO : {})}
    >
      <title>{t.axisHints[axis]}</title>
      {t.axes[axis]}{' '}
      <tspan fontWeight={700} fill="var(--mantine-color-text)">
        {value}
      </tspan>
    </text>
  );
}

/** "Feasibility: N%" below the box. */
export function FeasibilityLine({ pct }: { pct: number }) {
  return (
    <Text size="sm" mt={6}>
      {he.trilemma.feasibility}{' '}
      <Text span fw={700} style={{ direction: 'ltr', unicodeBidi: 'isolate' }}>
        {pct}%
      </Text>
    </Text>
  );
}
