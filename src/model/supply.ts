import type { CapacityPoint, SupplyScenario, SupplySource } from '../schema';
import { pchip, roundEditedPower } from './math';
import { energyOf } from './units';

/** הייצור של מקור אחד בשנה אחת: הספק מותקן (W), אנרגיה (J) והספק יציב (W). */
export interface SupplyPoint {
  year: number;
  source: string;
  power: number;
  energy: number;
  firmPower: number;
}

/** אינטרפולציה לינארית בין נקודות העוגן (W). לפני הנקודה הראשונה ואחרי האחרונה הערך קבוע. */
export function interpolateCapacity(points: CapacityPoint[], year: number): number {
  if (points.length === 0) return 0;
  // הנקודות כמעט תמיד כבר ממוינות (setCapacityAt ממיין); ממיינים עותק רק כשצריך.
  const isSorted = points.every((p, i) => i === 0 || points[i - 1].year <= p.year);
  const sorted = isSorted ? points : [...points].sort((a, b) => a.year - b.year);
  if (year <= sorted[0].year) return sorted[0].power;
  const last = sorted[sorted.length - 1];
  if (year >= last.year) return last.power;
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1];
    const b = sorted[i];
    if (year <= b.year) {
      return a.power + ((b.power - a.power) * (year - a.year)) / (b.year - a.year);
    }
  }
  return last.power;
}

/** האנרגיה בשנה (J) של הספק מותקן (W) במקדם ניצול cf: W × CF × שניות בשנה. */
export const sourceEnergy = (power: number, cf: number): number => energyOf(power, cf);

/** ההספק המותקן של מקור בשנה מסוימת (W), אחרי סימון ההשתתפות ושנת ההוצאה משימוש. */
export function sourceCapacity(source: SupplySource, year: number): number {
  if (!source.enabled) return 0;
  if (source.retireYear !== undefined && year >= source.retireYear) return 0;
  return interpolateCapacity(source.capacity, year);
}

/** אנרגיה = W × CF × שנה, והספק יציב = W × capacityCredit. */
export function computeSupply(scenario: SupplyScenario, years: number[]): SupplyPoint[] {
  const out: SupplyPoint[] = [];
  for (const year of years) {
    for (const s of scenario.sources) {
      const power = sourceCapacity(s, year);
      out.push({
        year,
        source: s.key,
        power,
        energy: sourceEnergy(power, s.capacityFactor),
        firmPower: power * s.capacityCredit,
      });
    }
  }
  return out;
}

/** קובע את ההספק (W) בשנה מסוימת: מעדכן את נקודת העוגן של השנה, או מוסיף אחת. שאר הנקודות לא משתנות. */
export function setCapacityAt(points: CapacityPoint[], year: number, power: number): CapacityPoint[] {
  const exists = points.some((p) => p.year === year);
  const next = exists ? points.map((p) => (p.year === year ? { year, power } : p)) : [...points, { year, power }];
  return next.sort((a, b) => a.year - b.year);
}

/**
 * Sets the power (W) at one of the panel's visible years, and re-derives the anchors in between that the panel does not
 * show (the yearly points of a rule curve): their values come from the monotone cubic (PCHIP) through the visible years'
 * values (the edited one, and the others as they are now), so they never overshoot the visible values around them.
 * Visible years that have an anchor, and anchors outside the visible range, keep their values; a hidden value is
 * rounded to the power step. UI editing helper (the engines don't use it).
 */
export function setAnchorSmooth(
  points: CapacityPoint[],
  visibleYears: number[],
  year: number,
  power: number,
): CapacityPoint[] {
  if (visibleYears.length === 0) return setCapacityAt(points, year, power);
  const ys = visibleYears.map((y) => (y === year ? power : interpolateCapacity(points, y)));
  const visible = new Set(visibleYears);
  const first = visibleYears[0];
  const last = visibleYears[visibleYears.length - 1];
  const next = points.map((p) => {
    if (p.year === year) return { year, power };
    if (visible.has(p.year) || p.year < first || p.year > last) return p;
    return { year: p.year, power: roundEditedPower(pchip(visibleYears, ys, p.year)) };
  });
  if (!points.some((p) => p.year === year)) next.push({ year, power });
  return next.sort((a, b) => a.year - b.year);
}

/** משנה ערך של סליידר מקור משנה זו ואילך. */
export const SCALE_FROM_YEAR = 2030;

/**
 * קובע את ההספק בשנת האופק ל-power (W), ומכפיל את כל נקודות העוגן מ-fromYear ועד שנת האופק באותו יחס
 * (חדש / ישן), כך שצורת העקומה נשמרת. אם אין נקודה ב-fromYear נוספת אחת (בערך המאונטרפל).
 * נקודות לפני fromYear לא משתנות. אם הערך הישן באופק 0 אין יחס, ונקבע רק ערך האופק.
 */
export function scaleCapacityFrom(
  points: CapacityPoint[],
  fromYear: number,
  horizonYear: number,
  power: number,
): CapacityPoint[] {
  const old = interpolateCapacity(points, horizonYear);
  if (old <= 0 || fromYear >= horizonYear || points.length === 0) {
    return setCapacityAt(points, horizonYear, power);
  }
  const factor = power / old;
  let next = setCapacityAt(points, horizonYear, old);
  const firstYear = next[0].year;
  if (fromYear > firstYear && !next.some((p) => p.year === fromYear)) {
    next = setCapacityAt(next, fromYear, interpolateCapacity(points, fromYear));
  }
  return next.map((p) =>
    p.year === horizonYear
      ? { year: p.year, power }
      : p.year >= fromYear && p.year < horizonYear
        ? { year: p.year, power: roundEditedPower(p.power * factor) }
        : p,
  );
}
