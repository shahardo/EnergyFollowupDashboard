import type { CSSProperties } from 'react';
import { fromPct, toPct } from '../../model/units';
import { Button, Group, Paper, SegmentedControl, Slider, Stack, Text, Title } from '@mantine/core';
import { weightPresets } from '../../data/trilemma';
import { he } from '../../i18n/he';
import { FEASIBILITY_WEIGHT_FULL, PRIORITY_AXES, normalizeWeights, type PriorityAxis } from '../../model/priority';
import { RETIRE_YEARS, usePriorityStore } from '../../store/priorityStore';
import { fmt } from '../../utils/format';

/** The colour of each priority axis (in the slider and the label). */
export const AXIS_COLORS: Record<PriorityAxis, string> = {
  sustainability: 'teal',
  affordability: 'orange',
  security: 'blue',
  feasibility: 'grape',
};

/** A slider row: a label on the right, a slider, and a value on the left. */
function SliderRow(props: {
  label: string;
  color: string;
  value: number;
  min: number;
  max: number;
  step: number;
  side: string;
  thumbLabel: string;
  onChange: (v: number) => void;
}) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(8rem, 11rem) 1fr 3.5rem', gap: 12, alignItems: 'center' }}>
      <Text size="sm" fw={500} c={props.color}>
        {props.label}
      </Text>
      <Slider
        color={props.color}
        value={props.value}
        min={props.min}
        max={props.max}
        step={props.step}
        onChange={props.onChange}
        thumbLabel={props.thumbLabel}
        label={null}
      />
      <Text size="sm" fw={600} ta="left" style={{ direction: 'ltr' }}>
        {props.side}
      </Text>
    </div>
  );
}

/** One colour per ready-made weight set (a Mantine palette name). */
const PRESET_COLORS = { climate: 'green', balanced: 'grape', security: 'orange' } as const;

/** A tinted pill in the preset's colour: a light wash of it as the fill and border, the text mixed towards the page's ink. */
function presetStyle(color: string): CSSProperties {
  const c = `var(--mantine-color-${color}-6)`;
  return {
    backgroundColor: `color-mix(in srgb, ${c} 16%, var(--surface))`,
    borderColor: `color-mix(in srgb, ${c} 40%, var(--surface))`,
    color: `color-mix(in srgb, ${c} 72%, var(--ink))`,
  };
}

/** The weights panel: a slider for each axis (the normalised weight at the side), and buttons for ready-made sets. */
export function WeightsPanel() {
  const weights = usePriorityStore((s) => s.weights);
  const setWeight = usePriorityStore((s) => s.setWeight);
  const setWeights = usePriorityStore((s) => s.setWeights);
  const t = he.priority;
  const n = normalizeWeights(weights);
  return (
    <Paper withBorder p="sm" radius="md">
      <Title order={3} fz="sm" mb="xs">
        {t.weightsTitle}
      </Title>
      <Stack gap="sm">
        {PRIORITY_AXES.map((a) => (
          <SliderRow
            key={a}
            label={t.axes[a]}
            color={AXIS_COLORS[a]}
            value={weights[a]}
            min={0}
            max={100}
            step={5}
            side={`${fmt(n[a] * 100, 0)}%`}
            thumbLabel={t.weightThumb(t.axes[a])}
            onChange={(v) => setWeight(a, v)}
          />
        ))}
        <Group gap={6}>
          <Text size="xs" c="dimmed">
            {t.presetsLabel}
          </Text>
          {(Object.keys(weightPresets) as (keyof typeof weightPresets)[]).map((k) => (
            <Button
              key={k}
              size="compact-xs"
              variant="default"
              style={presetStyle(PRESET_COLORS[k])}
              onClick={() => setWeights(weightPresets[k])}
            >
              {t.presets[k]}
            </Button>
          ))}
        </Group>
      </Stack>
    </Paper>
  );
}

/** The build and retire panel: the feasibility threshold for new build, the early-retirement threshold and its end year. */
export function OptionsPanel() {
  const minFeasibility = usePriorityStore((s) => s.minFeasibility);
  const minFeasibilityPct = Math.round(toPct(minFeasibility));
  const retireBelow = usePriorityStore((s) => s.retireBelow);
  const retireByYear = usePriorityStore((s) => s.retireByYear);
  const setOptions = usePriorityStore((s) => s.setOptions);
  const t = he.priority;
  return (
    <Paper withBorder p="sm" radius="md">
      <Title order={3} fz="sm" mb="xs">
        {t.optionsTitle}
      </Title>
      <Stack gap="sm">
        <SliderRow
          label={t.minFeasibility}
          color="grape"
          value={minFeasibilityPct}
          min={0}
          max={100}
          step={5}
          side={`${minFeasibilityPct}%`}
          thumbLabel={t.minFeasibility}
          onChange={(v) => setOptions({ minFeasibility: fromPct(v) })}
        />
        <Text size="xs" c="dimmed" mt={-6}>
          {t.minFeasibilityHint}
        </Text>
        <SliderRow
          label={t.retireBelow}
          color="red"
          value={retireBelow}
          min={0}
          max={10}
          step={0.5}
          side={retireBelow > 0 ? fmt(retireBelow, 1) : t.retireOff}
          thumbLabel={t.retireBelow}
          onChange={(v) => setOptions({ retireBelow: v })}
        />
        <Group gap="sm" wrap="wrap">
          <Text size="sm" fw={500}>
            {t.retireByYear}
          </Text>
          <SegmentedControl
            size="xs"
            aria-label={t.retireByYear}
            disabled={retireBelow <= 0}
            value={String(retireByYear)}
            onChange={(v) => setOptions({ retireByYear: Number(v) })}
            data={RETIRE_YEARS.map((y) => String(y))}
          />
        </Group>
        <Text size="xs" c="dimmed" mt={-6}>
          {t.retireHint(retireByYear)}
        </Text>
        <Text size="xs" c="dimmed">
          {t.startHint(FEASIBILITY_WEIGHT_FULL * 100)}
        </Text>
      </Stack>
    </Paper>
  );
}
