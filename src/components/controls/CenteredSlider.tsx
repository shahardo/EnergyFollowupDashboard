import { ActionIcon, Collapse, Slider, Text } from '@mantine/core';
import { useState, type ReactNode } from 'react';
import type { SliderRange } from '../../model/sliderRange';
import { useUiStore } from '../../store/uiStore';
import classes from './CenteredSlider.module.css';
import { COLLAPSE_MS, withBusyCursor } from './busy';
import { ColorSquare } from './inputs';

interface Props {
  /** תוכן לפני השם, למשל תיבת סימון. */
  leading?: ReactNode;
  label: string;
  color: string;
  value: number;
  range: SliderRange;
  onChange: (v: number) => void;
  /** שם נגיש לידית. */
  thumbLabel: string;
  /** הטקסט בבועה מעל הידית בזמן גרירה. */
  formatValue: (v: number) => string;
  /** הערך הראשי בצד, למשל "182 TWh". */
  sideValue: string;
  /** שורה קטנה מתחת לערך, למשל "+12 מהבסיס". */
  sideNote?: string;
  disabled?: boolean;
  /**
   * true (ברירת מחדל): הבסיס באמצע, שנת בסיס בולטת ובלי פס מילוי.
   * false: סליידר רגיל מהמינימום (למשל אחוז הפחתה), עם פס מילוי בצבע.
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
 * שורת סליידר "ציר": הבסיס תמיד באמצע (range מ-centeredRange), שנתות לאורך הציר,
 * והתוצאה (למשל ה-TWh ב-2050) מוצגת בצד. רמת הפירוט (uiStore.detail) נקראת מהחנות: medium מסתיר את
 * הערכים בצד, low משאיר רק את השם (כמו מקרא).
 */
export function CenteredSlider({
  leading,
  label,
  color,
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
          <ColorSquare color={color} />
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
          <Collapse in={gear.open} transitionDuration={COLLAPSE_MS} className={classes.details}>
            <div className={`${classes.panel} ${classes.joined}`}>{children}</div>
          </Collapse>
        )}
      </div>
    </div>
  );
}
