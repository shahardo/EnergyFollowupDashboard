import type { KeyboardEvent } from 'react';
import { he } from '../../i18n/he';
import { useUiStore, type Units } from '../../store/uiStore';
import { withBusyCursor } from '../controls/busy';
import classes from './UnitsControl.module.css';

type Group = 'energy' | 'electricity' | 'gas' | 'emissions';

/** The buttons in order (in RTL: the first is the rightmost): energy, electricity, gas, emissions. Also the order of arrow-key movement. */
const BUTTONS: { value: Units; group: Group }[] = [
  { value: 'toe', group: 'energy' },
  { value: 'twh', group: 'electricity' },
  { value: 'gw', group: 'electricity' },
  { value: 'gweff', group: 'electricity' },
  { value: 'bcm', group: 'gas' },
  { value: 'co2', group: 'emissions' },
];
const GROUPS: Group[] = ['energy', 'electricity', 'gas', 'emissions'];
const colorVar = (g: Group) => `var(--unit-${g})`;

/** The charts' unit selector, grouped into energy / electricity / gas / emissions categories, each in its own colour. */
export function UnitsControl({ className }: { className?: string }) {
  const units = useUiStore((s) => s.units);
  const setUnits = useUiStore((s) => s.setUnits);
  const energyUnit = useUiStore((s) => s.energyUnit);
  const t = he.topBar;
  // The energy button names the total-energy unit picked on the charts' Y-axis menu.
  const label: Record<Units, string> = { toe: t.energyUnitShort[energyUnit], twh: t.twh, gw: t.gw, gweff: t.gweff, bcm: t.bcm, co2: t.co2 };
  const title: Partial<Record<Units, string>> = { toe: t.toeTitle, gw: t.gwTitle, gweff: t.gweffTitle, bcm: t.bcmTitle, co2: t.co2Title };

  // Arrows: in RTL, left = the next button.
  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = BUTTONS.findIndex((b) => b.value === units);
    const next = BUTTONS[(i + step + BUTTONS.length) % BUTTONS.length]!.value;
    withBusyCursor(() => setUnits(next));
    (e.currentTarget.querySelector(`[data-value="${next}"]`) as HTMLElement | null)?.focus();
  };

  return (
    <div className={`${classes.root} ${className ?? ''}`} role="radiogroup" aria-label={t.units} onKeyDown={onKeyDown}>
      {GROUPS.map((group) => (
        <div
          key={group}
          className={classes.group}
          role="group"
          aria-label={t.unitGroups[group]}
          style={{ ['--unit-color' as string]: colorVar(group) }}
        >
          <div className={classes.caption} aria-hidden>
            {t.unitGroups[group]}
          </div>
          <div className={classes.buttons}>
            {BUTTONS.filter((b) => b.group === group).map(({ value }) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={units === value}
                tabIndex={units === value ? 0 : -1}
                data-value={value}
                data-active={units === value || undefined}
                title={title[value] ?? t.unitGroups[group]}
                className={classes.button}
                onClick={() => withBusyCursor(() => setUnits(value))}
              >
                {label[value]}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
