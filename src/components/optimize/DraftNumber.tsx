import { NumberInput } from '@mantine/core';
import { useEffect, useState } from 'react';

interface Props {
  label?: string;
  ariaLabel?: string;
  /** The value in display units; undefined = empty. */
  value: number | undefined;
  /** Called with a valid in-range number, or with undefined when the field is emptied (only if `allowEmpty`). */
  onValue: (v: number | undefined) => void;
  min: number;
  max: number;
  step?: number;
  decimals?: number;
  w?: number;
  allowEmpty?: boolean;
  suffix?: string;
  description?: string;
  placeholder?: string;
}

const same = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));

/**
 * A number field that keeps what is being typed (an emptied field, "0.", an out-of-range number) in its own draft and
 * passes only valid, in-range values on, so a half-typed or impossible value never reaches the store (a value outside
 * the schema's range would make the saved state invalid). It follows the value when it changes from outside (a reset).
 */
export function DraftNumber({ label, ariaLabel, value, onValue, min, max, step = 1, decimals = 2, w = 80, allowEmpty = false, suffix, description, placeholder }: Props) {
  const [draft, setDraft] = useState<number | string>(value ?? '');
  useEffect(() => {
    setDraft((d) => (typeof d === 'number' && value !== undefined && same(d, value)) || (d === '' && value === undefined) ? d : (value ?? ''));
  }, [value]);
  const out = typeof draft === 'number' && (draft < min || draft > max);
  return (
    <NumberInput
      size="xs"
      w={w}
      label={label === undefined ? undefined : <span dir="rtl">{label}</span>}
      description={description}
      aria-label={ariaLabel ?? label?.replace(/\s*\n\s*/g, ' ')}
      hideControls
      min={min}
      max={max}
      step={step}
      decimalScale={decimals}
      clampBehavior="none"
      suffix={suffix}
      placeholder={placeholder}
      error={out}
      styles={{ label: { display: 'block', textAlign: 'right', whiteSpace: 'pre-line' }, input: { textAlign: 'right' } }}
      style={{ direction: 'ltr' }}
      value={draft}
      onChange={(x) => {
        setDraft(x);
        if (typeof x === 'number') {
          if (x >= min && x <= max) onValue(x);
        } else if (x === '' && allowEmpty) onValue(undefined);
      }}
      onBlur={() => {
        // an invalid draft goes back to the stored value
        if (out || (draft === '' && !allowEmpty)) setDraft(value ?? '');
      }}
    />
  );
}
