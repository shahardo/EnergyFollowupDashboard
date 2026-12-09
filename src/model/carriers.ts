import type { DemandScenario, ScenarioPlanParams, SectorDemand } from '../schema';
import { seriesAt, type DemandPoint } from './demand';
import type { SupplyPoint } from './supply';
import { linearShare } from './math';
import { applyMeasures, type MeasuredTotal } from './measures';

/** הביקוש שאינו חשמל של מגזר אחד בשנה אחת (J אנרגיה סופית, לפני התייעלות וחיסכון). */
export interface NonElectricPoint {
  year: number;
  sector: string;
  fuels: number;
  gas: number;
}

/**
 * Non-electric demand of every sector in every year: the base value at its yearly growth rate (compounded), minus the
 * fuel that electrification replaces: electrifyOffset × (the sector's electricity in the year − in the base year),
 * floored at 0. A sector with a yearly series takes its fuels and gas from it, times the growth rate as an adjustment.
 * `demandPoints` הם הביקוש לחשמל לפי מגזר (projectDemand).
 */
export function projectNonElectric(demand: DemandScenario, demandPoints: DemandPoint[]): NonElectricPoint[] {
  const elec = new Map(demandPoints.map((p) => [`${p.sector}|${p.year}`, p.energy]));
  const out: NonElectricPoint[] = [];
  for (const s of demand.sectors) {
    const ne = s.nonElectric;
    if (!ne) continue;
    const e0 = elec.get(`${s.key}|${demand.baseYear}`) ?? 0;
    for (let year = demand.baseYear; year <= demand.horizonYear; year++) {
      const grow = Math.pow(1 + ne.growthRate, year - demand.baseYear);
      if (s.series) {
        // A yearly series already holds the electrification: no offset, the growth rate is an extra adjustment.
        const fuels = seriesAt(s.series, year, 'fuels') * grow;
        out.push({ year, sector: s.key, fuels, gas: seriesAt(s.series, year, 'gas') * grow });
        continue;
      }
      const displaced = (ne.electrifyOffset ?? 0) * Math.max(0, (elec.get(`${s.key}|${year}`) ?? 0) - e0);
      out.push({ year, sector: s.key, fuels: Math.max(0, ne.fuels * grow - displaced), gas: ne.gas * grow });
    }
  }
  return out;
}

/** האם למגזר יש ביקוש שאינו חשמל. */
export const hasNonElectric = (s: SectorDemand): boolean =>
  !!s.nonElectric && (s.nonElectric.fuels > 0 || s.nonElectric.gas > 0);

/** הביקוש שאינו חשמל בכל שנה, אחרי התייעלות וחיסכון (אותם שברים כמו בחשמל), לפי נשא: דלקים וגז ישיר. */
export interface NonElectricMeasured {
  fuels: MeasuredTotal[];
  gas: MeasuredTotal[];
}

/**
 * סוכם את הביקוש שאינו חשמל של המגזרים שעוברים את `include` ומפעיל עליו את ההפחתות של התרחיש.
 * השדות של השיא תמיד 0: לדלקים אין שיא חשמלי.
 */
export function measureNonElectric(
  demand: DemandScenario,
  points: NonElectricPoint[],
  years: number[],
  include: (sector: string) => boolean = () => true,
): NonElectricMeasured {
  const fuels = new Map<number, number>();
  const gas = new Map<number, number>();
  for (const p of points) {
    if (!include(p.sector)) continue;
    fuels.set(p.year, (fuels.get(p.year) ?? 0) + p.fuels);
    gas.set(p.year, (gas.get(p.year) ?? 0) + p.gas);
  }
  const measure = (m: Map<number, number>) =>
    applyMeasures(
      years.map((year) => ({ year, energy: m.get(year) ?? 0, peak: 0 })),
      demand.measures,
      demand.baseYear,
      demand.horizonYear,
    );
  return { fuels: measure(fuels), gas: measure(gas) };
}

/** החלקים של ביקוש הדלקים בשנה: דלקים נקיים, מימן, והשאר פוסילי. סכומם 1. */
export interface FuelShares {
  importClean: number;
  hydrogenImport: number;
  importFossil: number;
}

/**
 * תמהיל הדלקים בשנה: הדלקים הנקיים והמימן עולים לינארית משנת ההתחלה שלהם (0) ועד share בשנת האופק;
 * יבוא הדלקים הפוסיליים משלים. אם הנקיים והמימן עוברים יחד 1, הם מוקטנים באותו יחס.
 */
export function fuelShares(year: number, params: ScenarioPlanParams, horizonYear: number): FuelShares {
  const part = ({ start, share }: { start: number; share: number }) =>
    year < start ? 0 : share * linearShare(year, start, horizonYear);
  let clean = part(params.cleanFuels);
  let hydrogen = part(params.hydrogen);
  const sum = clean + hydrogen;
  if (sum > 1) {
    clean /= sum;
    hydrogen /= sum;
  }
  return { importClean: clean, hydrogenImport: hydrogen, importFossil: Math.max(0, 1 - clean - hydrogen) };
}

/** מפתחות מקורות הדלק, מלמטה למעלה בערימה. */
export const FUEL_KEYS = ['importClean', 'hydrogenImport', 'importFossil'] as const;

/** Whether a source key is one of the fuel bands (`FUEL_KEYS`): the key a power plant and a fuel band can share. */
export const isFuelBand = (key: string): boolean => (FUEL_KEYS as readonly string[]).includes(key);

/**
 * מקורות הדלק שמספקים ביקוש דלקים (נטו, J לכל שנה) לפי תמהיל השנה (fuelShares).
 * בצורה של SupplyPoint (power ו-firmPower תמיד 0), כדי שגרף ההיצע ימיר אותם כמו כל מקור.
 */
export function fuelSupplyPoints(
  fuels: { year: number; energy: number }[],
  params: ScenarioPlanParams,
  horizonYear: number,
): SupplyPoint[] {
  return fuels.flatMap(({ year, energy }) => {
    const shares = fuelShares(year, params, horizonYear);
    return FUEL_KEYS.map((source) => ({ year, source, power: 0, energy: energy * shares[source], firmPower: 0 }));
  });
}
