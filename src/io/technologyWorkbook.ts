import { CLEARABLE_TECH_FIELDS, TECH_FIELD_ORDER, TECH_FIELDS, type TechField } from '../data/technologyFields';
import { he } from '../i18n/he';
import { clamp } from '../model/math';
import { interpolateCapacity, setInitialPower } from '../model/supply';
import { fromGW, toGW } from '../model/units';
import type { SupplySource } from '../schema';
import { unprotectCell } from './csvExport';

/** The initial-power column's heading (the fleet in the base year, GW): a column of the sheet, not a field of the source. */
export function initialPowerHeader(): string {
  const t = he.assumptions;
  return `${t.columns.initialPower} (${t.columnUnits.initialPower})`;
}

/** A source's initial power as the sheet shows it (GW). */
const initialGW = (s: SupplySource, baseYear: number): number => Number(toGW(interpolateCapacity(s.capacity, baseYear)).toPrecision(14));

/** A field's column heading: its table heading and unit, e.g. "CAPEX ($/kW)". */
export function techHeader(field: TechField): string {
  const t = he.assumptions;
  const unit = t.columnUnits[field];
  return unit ? `${t.columns[field]} (${unit})` : t.columns[field];
}

/** The value as the table shows it (display units), exact enough to read back as the same number. */
const shown = (v: number, field: TechField): number => Number((v * TECH_FIELDS[field].scale).toPrecision(14));

/**
 * The technology table as rows (header first): one row per supply source, with the columns of the table's editable
 * fields in the units it shows (initial power GW in the base year, start year, CAPEX $/kW, OPEX, life, CF %, credit %, cap GW, build rate GW/y). A blank cell
 * is a field the source has no value for (no start-year limit, no cap). The computed LCOE columns are not exported.
 */
export function technologyRows(sources: SupplySource[], baseYear: number): (string | number)[][] {
  const h = he.assumptions.system.file.techHead;
  const rows: (string | number)[][] = [[h.name, h.key, h.enabled, initialPowerHeader(), ...TECH_FIELD_ORDER.map(techHeader)]];
  for (const s of sources) {
    rows.push([
      s.label,
      s.key,
      s.enabled ? 1 : 0,
      initialGW(s, baseYear),
      ...TECH_FIELD_ORDER.map((f) => {
        const v = s[f];
        return v === undefined ? '' : shown(v, f);
      }),
    ]);
  }
  return rows;
}

/** What reading a technology sheet gives: the changes to apply, per source key. */
export type TechnologyImport =
  | { ok: true; patches: Record<string, Partial<SupplySource>>; changed: number; ignored: number; badCells: number }
  | { ok: false; reason: 'columns' };

const text = (v: unknown): string => (v === null || v === undefined ? '' : unprotectCell(String(v).trim()));

/** A cell as a number (a decimal comma is accepted); NaN when it is not a number. */
function numberOf(v: unknown): number {
  if (typeof v === 'number') return v;
  const s = text(v).replace(',', '.');
  return s === '' ? NaN : Number(s);
}

/** A cell as an on / off flag, or undefined when it is neither. */
function flagOf(v: unknown): boolean | undefined {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v === 1 ? true : v === 0 ? false : undefined;
  const s = text(v).toLowerCase();
  if (['1', 'true', 'yes', 'כן'].includes(s)) return true;
  if (['0', 'false', 'no', 'לא'].includes(s)) return false;
  return undefined;
}

/**
 * The changes in a technology sheet (header row first, columns found by their headings), the inverse of
 * `technologyRows`, against the current sources: only the fields whose value differs are returned, so a file exported
 * and read back changes nothing. A blank start-year, cap or build-rate cell clears that field (a blank initial-power cell leaves the fleet alone); a blank cell elsewhere,
 * or one that is not a non-negative number, leaves the field alone (and is counted in `badCells` when it has text).
 * Rows whose key is not a current source are counted in `ignored`. Null-columns: no key column, or no field column.
 */
export function parseTechnologyRows(
  rows: unknown[][],
  sources: SupplySource[],
  baseYear: number,
  horizonYear: number,
): TechnologyImport {
  const h = he.assumptions.system.file.techHead;
  const head = (rows[0] ?? []).map((c) => text(c).toLowerCase());
  const col = (...names: string[]) => head.findIndex((c) => names.map((n) => n.toLowerCase()).includes(c));
  const keyCol = col('key', h.key);
  const enabledCol = col('enabled', h.enabled);
  const initialCol = col(initialPowerHeader(), 'initialPower');
  const fieldCols = TECH_FIELD_ORDER.map((f) => ({ field: f, col: col(techHeader(f), f) })).filter((c) => c.col >= 0);
  if (keyCol < 0 || (fieldCols.length === 0 && enabledCol < 0 && initialCol < 0)) return { ok: false, reason: 'columns' };

  const byKey = new Map(sources.map((s) => [s.key, s]));
  const patches: Record<string, Partial<SupplySource>> = {};
  let ignored = 0;
  let badCells = 0;
  for (const row of rows.slice(1)) {
    const key = text(row[keyCol]);
    if (!key) continue; // a blank line
    const src = byKey.get(key);
    if (!src) {
      ignored++;
      continue;
    }
    const patch: Partial<SupplySource> = {};
    if (enabledCol >= 0 && text(row[enabledCol]) !== '') {
      const on = flagOf(row[enabledCol]);
      if (on === undefined) badCells++;
      else if (on !== src.enabled) patch.enabled = on;
    }
    if (initialCol >= 0 && text(row[initialCol]) !== '') {
      const x = numberOf(row[initialCol]);
      if (!Number.isFinite(x) || x < 0) badCells++;
      else {
        const now = initialGW(src, baseYear);
        if (Math.abs(x - now) > 1e-9 * Math.max(1, Math.abs(now))) {
          patch.capacity = setInitialPower(src.capacity, baseYear, horizonYear, fromGW(x));
        }
      }
    }
    for (const { field, col: c } of fieldCols) {
      const cell = row[c];
      const current = src[field];
      if (text(cell) === '') {
        if (CLEARABLE_TECH_FIELDS.has(field) && current !== undefined) (patch as Record<string, unknown>)[field] = undefined;
        continue;
      }
      const x = numberOf(cell);
      if (!Number.isFinite(x) || x < 0) {
        badCells++;
        continue;
      }
      const f = TECH_FIELDS[field];
      if (current !== undefined) {
        const now = shown(current, field);
        if (Math.abs(x - now) <= 1e-9 * Math.max(1, Math.abs(now))) continue;
      }
      const si = f.integer ? Math.round(x) : x / f.scale;
      (patch as Record<string, unknown>)[field] = field === 'capacityFactor' || field === 'capacityCredit' ? clamp(si, 0, 1) : si;
    }
    if (Object.keys(patch).length) patches[key] = patch;
  }
  return { ok: true, patches, changed: Object.keys(patches).length, ignored, badCells };
}
