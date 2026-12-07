import { SegmentedControl } from '@mantine/core';
import { he } from '../../i18n/he';
import { useUiStore, type SupplyLimit } from '../../store/uiStore';
import { withBusyCursor } from '../controls/busy';

const OPTIONS: { value: SupplyLimit; label: string }[] = [
  { value: 'free', label: he.supplyLimit.free },
  { value: 'limited', label: he.supplyLimit.limited },
];

/**
 * The "היצע: חופשי / מוגבל לביקוש" switch in the supply chart card. It changes how the supply is computed and drawn
 * (`uiStore.supplyLimit`, persisted) and writes nothing to the scenario.
 */
export function ModeToggle() {
  const value = useUiStore((s) => s.supplyLimit);
  const setValue = useUiStore((s) => s.setSupplyLimit);
  return (
    <SegmentedControl
      size="xs"
      aria-label={he.supplyLimit.ariaLabel}
      title={value === 'free' ? he.supplyLimit.freeHint : he.supplyLimit.limitedHint}
      value={value}
      onChange={(v) => withBusyCursor(() => setValue(v as SupplyLimit))}
      data={OPTIONS}
    />
  );
}
