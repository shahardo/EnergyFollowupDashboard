import { FUEL_UNITS } from '../data/fuelUnits';
import { FUEL_COMMODITIES, sampleSystem } from '../data/lcoeSystem';
import { he } from '../i18n/he';
import { anchorYears } from '../model/carbonShape';
import { fromBCM, fromPct, toBCM, toPct } from '../model/units';
import { SystemOverridesSchema, type SystemOverrides } from '../schema';
import { unprotectCell } from './csvExport';

/** $/kg ↔ $/t, the unit people quote a carbon price in. */
const PER_TONNE = 1000;

/** The row keys of the system sheet (the "מזהה" column); the import reads rows by them. */
export const SYSTEM_KEYS = ['discountRate', 'reserveMargin', 'carbonPrice', 'fuelPrice', 'fuelPriceEnd', 'gasAnnualMax', 'gasTotalMax', 'emissionTarget', 'cdrPrice'] as const;
type SystemKey = (typeof SYSTEM_KEYS)[number];

/** Exact enough that a sample value written out and read back stays within the store's "equals the sample" tolerance. */
const exact = (x: number): number => Number(x.toPrecision(14));

/**
 * The "system and prices" assumptions as a table (header first): one row per value, in the units the box shows
 * (discount rate in %, carbon price in $/t, fuel prices in the unit people quote). Every value is written, the sample
 * ones too, so the file is a complete sheet to edit; reading it back keeps only what differs from the sample.
 * The two natural-gas limits (BCM/y, BCM from the base year on) and the emissions target (% of the base year's emissions in
 * the horizon year) are written with an empty value when there is none; the carbon-removal price is one row per anchor year ($/t).
 * Columns: name, key, item (a year for the carbon price, a fuel for the fuel prices), value, unit.
 */
export function systemRows(overrides: SystemOverrides, baseYear: number, horizonYear: number): (string | number)[][] {
  const t = he.assumptions.system;
  const h = t.file.head;
  const rows: (string | number)[][] = [[h.name, h.key, h.item, h.value, h.unit]];
  rows.push([t.discountRate, 'discountRate', '', exact(toPct(overrides.discountRate ?? sampleSystem.discountRate)), '%']);
  rows.push([t.reserveMargin, 'reserveMargin', '', exact(overrides.reserveMargin ?? sampleSystem.reserveMargin), '']);
  const carbon =
    overrides.carbonPrice?.points ??
    anchorYears(baseYear, horizonYear).map((year) => ({ year, price: sampleSystem.emissionPenalty }));
  for (const p of carbon) rows.push([t.carbon, 'carbonPrice', p.year, exact(p.price * PER_TONNE), '$/t']);
  for (const f of sampleSystem.fuels) {
    const u = FUEL_UNITS[f.commodity];
    if (!u || !FUEL_COMMODITIES.has(f.commodity)) continue;
    const start = overrides.fuelPrices?.[f.commodity] ?? f.price;
    const end = overrides.fuelPricesEnd?.[f.commodity] ?? start;
    const name = t.fuels[f.commodity] ?? f.commodity;
    rows.push([`${t.fuelPrices}: ${name} ${t.fuelPriceIn(baseYear)}`, 'fuelPrice', f.commodity, exact(start * u.factor), u.unit]);
    rows.push([`${t.fuelPrices}: ${name} ${t.fuelPriceIn(horizonYear)}`, 'fuelPriceEnd', f.commodity, exact(end * u.factor), u.unit]);
  }
  const gas = he.assumptions.system.gas;
  rows.push([gas.annualRow, 'gasAnnualMax', '', overrides.gasAnnualMax === undefined ? '' : exact(toBCM(overrides.gasAnnualMax)), gas.annualUnit]);
  rows.push([gas.totalRow(baseYear), 'gasTotalMax', '', overrides.gasTotalMax === undefined ? '' : exact(toBCM(overrides.gasTotalMax)), gas.totalUnit]);
  const target = he.assumptions.system.target;
  rows.push([target.field(horizonYear), 'emissionTarget', '', overrides.emissionTarget === undefined ? '' : exact(toPct(overrides.emissionTarget)), '%']);
  const cdr = overrides.cdrPrice?.points ?? anchorYears(baseYear, horizonYear).map((year) => ({ year, price: sampleSystem.cdrPrice }));
  for (const p of cdr) rows.push([target.cdr, 'cdrPrice', p.year, exact(p.price * PER_TONNE), '$/t']);
  return rows;
}

/** What reading a system sheet gives: the overrides it holds, and how many rows were left out. */
export type SystemImport = { ok: true; overrides: SystemOverrides; rows: number; ignored: number } | { ok: false; reason: 'columns' | 'invalid' };

const text = (v: unknown): string => (v === null || v === undefined ? '' : unprotectCell(String(v).trim()));

/** A cell as a number (a decimal comma is accepted); NaN when it is empty or not a number. */
function numberOf(v: unknown): number {
  if (typeof v === 'number') return v;
  const s = text(v).replace(',', '.');
  return s === '' ? NaN : Number(s);
}

/**
 * The overrides in a system sheet (header row first, the columns found by their headings), the inverse of
 * `systemRows`. The file is a complete snapshot: what it holds replaces the current overrides, and values equal to the
 * sample are dropped by the store. A row with an unknown key, an unknown fuel or a value that is not a number is
 * counted in `ignored`; a value outside its range (a discount rate of 40%) makes the whole file `invalid`.
 */
export function parseSystemRows(rows: unknown[][]): SystemImport {
  const h = he.assumptions.system.file.head;
  const head = (rows[0] ?? []).map((c) => text(c).toLowerCase());
  const col = (...names: string[]) => head.findIndex((c) => names.includes(c));
  const keyCol = col('key', h.key);
  const itemCol = col('item', h.item);
  const valueCol = col('value', h.value);
  if (keyCol < 0 || valueCol < 0) return { ok: false, reason: 'columns' };

  const draft: { discountRate?: number; reserveMargin?: number; gasAnnualMax?: number; gasTotalMax?: number; emissionTarget?: number; cdr: { year: number; price: number }[]; carbon: { year: number; price: number }[]; fuel: Record<string, number>; fuelEnd: Record<string, number> } = {
    carbon: [],
    cdr: [],
    fuel: {},
    fuelEnd: {},
  };
  let used = 0;
  let ignored = 0;
  for (const row of rows.slice(1)) {
    const key = text(row[keyCol]);
    if (!key) continue; // a blank line
    const value = numberOf(row[valueCol]);
    const item = itemCol < 0 ? '' : text(row[itemCol]);
    const known = (SYSTEM_KEYS as readonly string[]).includes(key);
    if ((key === 'gasAnnualMax' || key === 'gasTotalMax' || key === 'emissionTarget') && text(row[valueCol]) === '') {
      used++; // an empty value is the way to say "no limit"
      continue;
    }
    if (!known || !Number.isFinite(value)) {
      ignored++;
      continue;
    }
    switch (key as SystemKey) {
      case 'discountRate':
        draft.discountRate = fromPct(value);
        break;
      case 'reserveMargin':
        draft.reserveMargin = value;
        break;
      case 'carbonPrice': {
        const year = numberOf(item);
        if (!Number.isInteger(year)) {
          ignored++;
          continue;
        }
        draft.carbon.push({ year, price: value / PER_TONNE });
        break;
      }
      case 'emissionTarget':
        draft.emissionTarget = fromPct(value);
        break;
      case 'cdrPrice': {
        const year = numberOf(item);
        if (!Number.isInteger(year)) {
          ignored++;
          continue;
        }
        draft.cdr.push({ year, price: value / PER_TONNE });
        break;
      }
      case 'gasAnnualMax':
        draft.gasAnnualMax = fromBCM(value);
        break;
      case 'gasTotalMax':
        draft.gasTotalMax = fromBCM(value);
        break;
      case 'fuelPrice':
      case 'fuelPriceEnd': {
        const u = FUEL_UNITS[item];
        if (!u || !FUEL_COMMODITIES.has(item)) {
          ignored++;
          continue;
        }
        (key === 'fuelPrice' ? draft.fuel : draft.fuelEnd)[item] = value / u.factor;
        break;
      }
    }
    used++;
  }
  if (used === 0) return { ok: false, reason: 'columns' };

  const carbon = [...draft.carbon].sort((a, b) => a.year - b.year);
  const cdr = [...draft.cdr].sort((a, b) => a.year - b.year);
  const candidate: SystemOverrides = {
    ...(draft.discountRate !== undefined ? { discountRate: draft.discountRate } : {}),
    ...(draft.reserveMargin !== undefined ? { reserveMargin: draft.reserveMargin } : {}),
    ...(carbon.length ? { carbonPrice: { points: carbon } } : {}),
    ...(cdr.length ? { cdrPrice: { points: cdr } } : {}),
    ...(draft.emissionTarget !== undefined ? { emissionTarget: draft.emissionTarget } : {}),
    ...(Object.keys(draft.fuel).length ? { fuelPrices: draft.fuel } : {}),
    ...(Object.keys(draft.fuelEnd).length ? { fuelPricesEnd: draft.fuelEnd } : {}),
    ...(draft.gasAnnualMax !== undefined ? { gasAnnualMax: draft.gasAnnualMax } : {}),
    ...(draft.gasTotalMax !== undefined ? { gasTotalMax: draft.gasTotalMax } : {}),
  };
  const parsed = SystemOverridesSchema.safeParse(candidate);
  return parsed.success ? { ok: true, overrides: parsed.data, rows: used, ignored } : { ok: false, reason: 'invalid' };
}
