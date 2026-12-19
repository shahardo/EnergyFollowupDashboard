import { ActionIcon, Collapse, Slider, Text } from '@mantine/core';
import { useState, type ReactNode } from 'react';
import type { SliderRange } from '../../model/sliderRange';
import { useUiStore } from '../../store/uiStore';
import classes from './CenteredSlider.module.css';
import { COLLAPSE_MS, withBusyCursor } from './busy';
import { ItemIcon } from './ItemIcon';

interface Props {
  /** Content before the name, for example a checkbox. */
  leading?: ReactNode;
  label: string;
  color: string;
  /** The key of the row's icon (a source, category, sector or carrier); without it the row has a colour square. */
  iconKey?: string;
  value: number;
  range: SliderRange;
  onChange: (v: number) => void;
  /** The accessible name of the handle. */
  thumbLabel: string;
  /** The text in the bubble above the handle while dragging. */
  formatValue: (v: number) => string;
  /** The main value at the side, for example "182 TWh". */
  sideValue: string;
  /** A small line under the value, for example "+12 from base". */
  sideNote?: string;
  disabled?: boolean;
  /**
   * true (default): the base in the middle, a prominent base year and no fill bar.
   * false: an ordinary slider from the minimum (for example a reduction percentage), with a coloured fill bar.
   */
  centered?: boolean;
  /** If given: a three-dots button that opens `children` in a light panel. */
  gear?: { open: boolean; onToggle: () => void; label: string };
  children?: ReactNode;
}

/** Three dots: horizontal when the panel is closed, turned vertical (by CSS) while it is open. */
function DotsIcon() {
  return (
    <svg className={classes.dots} width="14" height="14" viewBox="0 0 14 14" aria-hidden>
      <circle cx="2.5" cy="7" r="1.5" fill="currentColor" />
      <circle cx="7" cy="7" r="1.5" fill="currentColor" />
      <circle cx="11.5" cy="7" r="1.5" fill="currentColor" />
    </svg>
  );
}

/**
 * The open-panel state of a list of rows: at most one row is open. Returns each row's `gear` prop. Opening or closing
 * is slow (the panel's tabs render, then it animates), so it shows the wait cursor through the animation.
 */
export function useSingleGear() {
  const [open, setOpen] = useState<string | null>(null);
  return (key: string, label: string) => ({
    open: open === key,
    onToggle: () => withBusyCursor(() => setOpen(open === key ? null : key), COLLAPSE_MS),
    label,
  });
}

/**
 * An "axis" slider row: the base is always in the middle (range from centeredRange), ticks along the axis,
 * and the result (for example the TWh in 2050) is shown at the side. The detail level (uiStore.detail) is read from the store: medium hides
 * the side values, low keeps only the name (like a legend).
 */
export function CenteredSlider({
  leading,
  label,
  color,
  iconKey,
  value,
  range,
  onChange,
  thumbLabel,
  formatValue,
  sideValue,
  sideNote,
  disabled,
  centered = true,
  gear,
  children,
}: Props) {
  const detail = useUiStore((s) => s.detail);
  const quarter = (range.max - range.min) / 4;
  const marks = [0, 1, 2, 3, 4].map((i) => ({ value: range.min + quarter * i }));
  return (
    <div className={classes.container}>
      <div className={`${classes.row} ${detail === 'medium' ? classes.medium : detail === 'low' ? classes.low : ''}`}>
        <div className={classes.name}>
          {leading}
          <ItemIcon iconKey={iconKey} color={color} />
          <Text size="sm" fw={500} truncate="end" title={label} c={disabled ? 'dimmed' : undefined}>
            {label}
          </Text>
        </div>
        {detail !== 'low' && (
          <div className={classes.sliderWrap}>
            <Slider
              min={range.min}
              max={range.max}
              step={range.step}
              value={Math.min(range.max, Math.max(range.min, value))}
              onChange={onChange}
              marks={marks}
              color={color}
              thumbLabel={thumbLabel}
              label={formatValue}
              disabled={disabled}
              styles={centered ? { bar: { display: 'none' } } : undefined}
            />
            {centered && <span className={classes.baseTick} aria-hidden />}
          </div>
        )}
        {detail === 'high' && (
          <div className={classes.value}>
            <Text size="sm" fw={600} c={disabled ? 'dimmed' : undefined}>
              {sideValue}
            </Text>
            {sideNote && (
              <Text size="xs" c="dimmed">
                {sideNote}
              </Text>
            )}
          </div>
        )}
        {detail !== 'low' && (
          <div className={classes.openerCell} data-open={gear?.open || undefined}>
            {gear && (
              <ActionIcon
                className={classes.opener}
                data-open={gear.open || undefined}
                variant="transparent"
                size="sm"
                aria-label={gear.label}
                aria-expanded={gear.open}
                onClick={gear.onToggle}
              >
                <DotsIcon />
              </ActionIcon>
            )}
          </div>
        )}
        {gear && detail !== 'low' && (
          <Collapse expanded={gear.open} transitionDuration={COLLAPSE_MS} className={classes.details}>
            <div className={`${classes.panel} ${classes.joined}`}>{children}</div>
          </Collapse>
        )}
      </div>
    </div>
  );
}
