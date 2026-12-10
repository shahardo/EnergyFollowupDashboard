/**
 * Demand data in the demand-model workbook's long format ("Demand for BI"): one row per sector / sub-sector / domain /
 * sub-domain / engine / fuel / year, with English and Hebrew label columns and the value in TOE.
 *
 * The pure part (this file) maps rows to the dashboard's sectors and sub-sectors (`applyDemandRows`) and writes a
 * scenario back as rows (`demandRows`). Reading and writing .xlsx files is in `demandWorkbookFile.ts` (it loads the
 * spreadsheet library on demand).
 */
import { projectNonElectric } from '../model/carriers';
import { projectDemand, sectorTotalEnergy, seriesAt, subSectorEnergy, type SeriesCarrier } from '../model/demand';
import { J_PER_PJ, J_PER_TOE, J_PER_TWH } from '../model/units';
import { yearRange } from '../model/years';
import { DemandScenarioSchema, type DemandScenario, type DemandSeriesPoint, type SectorDemand, type SubSector } from '../schema';

/** One row of the workbook (the English label columns, the year and the value in `units`). */
export interface DemandRow {
  sector: string;
  subSector: string;
  domain: string;
  subDomain: string;
  engine: string;
  fuel: string;
  units: string;
  year: number;
  value: number;
}

/** The workbook's columns, in order: [English header, Hebrew header]. */
export const DEMAND_COLUMNS = [
  'Sector',
  'Sub Sector',
  'Domain',
  'Sub Domain',
  'Engine',
  'Fuel',
  'Units',
  'מגזר',
  'תת מגזר',
  'תחום',
  'תת תחום',
  'סוג נתון',
  'מנוע',
  'דלק',
  'יחידות',
  'Year',
  'Value',
] as const;

/** J per unit, by the (upper-case) name in the Units column. An empty name is TOE (the workbook's unit). */
const UNIT_J: Record<string, number> = {
  '': J_PER_TOE,
  TOE: J_PER_TOE,
  KTOE: 1e3 * J_PER_TOE,
  MTOE: 1e6 * J_PER_TOE,
  J: 1,
  GJ: 1e9,
  TJ: 1e12,
  PJ: J_PER_PJ,
  MWH: J_PER_TWH / 1e6,
  GWH: J_PER_TWH / 1e3,
  TWH: J_PER_TWH,
};

/** J per unit of a Units cell, or undefined for an unknown unit. */
export const joulesPerUnit = (units: string): number | undefined => UNIT_J[units.trim().toUpperCase()];

/** The carrier a Fuel cell counts as; `null` = not a demand on the energy system (on-site solar). */
export function carrierOfFuel(fuel: string): SeriesCarrier | null {
  const f = fuel.trim().toLowerCase();
  if (f === 'electricity') return 'electricity';
  if (f === 'solar') return null;
  if (f === 'natural gas' || f === 'cng/lng' || f === 'lng' || f === 'gas') return 'gas';
  return 'fuels';
}

/** A mapping rule: every given field must match (case-insensitive); the first matching rule wins. */
interface Rule {
  sector: string;
  subSector?: string;
  domain?: string;
  subDomain?: string;
  /** The dashboard sector or sub-sector key. */
  key: string;
}

/** The workbook's categories → the dashboard's sectors and sub-sectors (the most specific rules first). */
const RULES: Rule[] = [
  { sector: 'buildings', domain: 'household', subDomain: 'household heating', key: 'heatCoolResidential' },
  { sector: 'buildings', domain: 'household', key: 'residential' },
  { sector: 'buildings', domain: 'commercial', subDomain: 'commercial heating', key: 'heatCoolCommercial' },
  { sector: 'buildings', domain: 'commercial', key: 'commercial' },
  { sector: 'industry', subDomain: 'industrial heating', key: 'industrialHeat' },
  { sector: 'industry', key: 'industry' },
  { sector: 'other', subSector: 'agriculture', key: 'agri' },
  { sector: 'other', subSector: 'water', key: 'water' },
  { sector: 'other', subSector: 'west bank', key: 'pa' },
  { sector: 'other', subSector: 'data centres', key: 'ai' },
  // General public services: in "commercial and services".
  { sector: 'other', subSector: 'other', key: 'commercial' },
  { sector: 'transportation', subSector: 'aviation', key: 'transportAviation' },
  { sector: 'transportation', subSector: 'shipping', key: 'transportShipping' },
  { sector: 'transportation', domain: 'car', subDomain: 'taxi', key: 'transportPublic' },
  { sector: 'transportation', domain: 'car', key: 'transportPrivate' },
  { sector: 'transportation', domain: 'motorcycle', key: 'transportPrivate' },
  { sector: 'transportation', domain: 'bus', key: 'transportPublic' },
  { sector: 'transportation', domain: 'public transport', key: 'transportPublic' },
  { sector: 'transportation', domain: 'train', subDomain: 'cargo train', key: 'transportFreight' },
  { sector: 'transportation', domain: 'train', key: 'transportPublic' },
  { sector: 'transportation', domain: 'truck', key: 'transportFreight' },
  { sector: 'transportation', domain: 'freight', key: 'transportFreight' },
  { sector: 'transportation', domain: 'special', key: 'transportAgri' },
  { sector: 'transportation', domain: 'heavy equipment', key: 'transportHeavy' },
];

const norm = (s: string) => s.trim().toLowerCase();

/**
 * The dashboard sector or sub-sector key of a row: by the rules, else a Domain or Sub Domain equal to a key in
 * `keys` (sectors added in a file are written that way); undefined when nothing matches.
 */
export function targetOf(row: DemandRow, keys: Set<string> = new Set()): string | undefined {
  const r = { sector: norm(row.sector), subSector: norm(row.subSector), domain: norm(row.domain), subDomain: norm(row.subDomain) };
  const hit = RULES.find(
    (x) =>
      x.sector === r.sector &&
      (x.subSector === undefined || x.subSector === r.subSector) &&
      (x.domain === undefined || x.domain === r.domain) &&
      (x.subDomain === undefined || x.subDomain === r.subDomain),
  );
  if (hit) return hit.key;
  for (const k of keys) if (norm(k) === r.domain || norm(k) === r.subDomain) return k;
  return undefined;
}

/** How rows went into a scenario. */
export interface DemandImportReport {
  /** Sectors and sub-sectors that got data from the file. */
  matched: string[];
  /** Sectors of the scenario that the file has no data for (they keep their values). */
  missing: string[];
  /** Row categories ("Sector / Sub Sector / Domain / Sub Domain") that map to nothing, ignored. */
  unmatched: string[];
  /** Rows with an unknown unit, ignored. */
  badUnits: string[];
  /** The file's first and last year. */
  years: [number, number] | null;
}

type Yearly = Map<number, DemandSeriesPoint>;

const zeroPoint = (year: number): DemandSeriesPoint => ({ year, electricity: 0, fuels: 0, gas: 0 });

/** A series from yearly sums, sorted, kept within [from, to] when the file covers any of those years. */
function toSeries(m: Yearly, from: number, to: number): DemandSeriesPoint[] {
  const all = [...m.values()].sort((a, b) => a.year - b.year);
  const inRange = all.filter((p) => p.year >= from && p.year <= to);
  return inRange.length ? inRange : all;
}

/** Sums series point by point (the union of their years; a missing year counts as its interpolated value). */
function sumSeries(list: DemandSeriesPoint[][]): DemandSeriesPoint[] {
  const years = [...new Set(list.flatMap((s) => s.map((p) => p.year)))].sort((a, b) => a - b);
  return years.map((year) => {
    const p = zeroPoint(year);
    for (const s of list) for (const c of ['electricity', 'fuels', 'gas'] as const) p[c] += seriesAt(s, year, c);
    return p;
  });
}

/**
 * A sector (or sub-sector's sector) on a yearly series: the base value is the series' base year, growth and efficiency
 * are reset to 0 (they become an adjustment on top), and non-electric demand is kept when the series has fuels or gas.
 */
function onSeries(s: SectorDemand, series: DemandSeriesPoint[], baseYear: number): SectorDemand {
  const hasNe = series.some((p) => p.fuels > 0 || p.gas > 0);
  const { sMidYear: _m, nonElectric: _n, ...rest } = s;
  void _m;
  void _n;
  return {
    ...rest,
    baseEnergy: seriesAt(series, baseYear, 'electricity'),
    growthRate: 0,
    curve: 'exp',
    efficiencyRate: 0,
    series,
    ...(hasNe
      ? { nonElectric: { fuels: seriesAt(series, baseYear, 'fuels'), gas: seriesAt(series, baseYear, 'gas'), growthRate: 0 } }
      : {}),
  };
}

/**
 * Puts the rows' yearly demand into a scenario: every sector or sub-sector the file covers gets a yearly `series`
 * (summed over its rows, converted to J); other sectors are kept. When a file covers any sub-sector of a sector, all of
 * its sub-sectors get a series (zero where the file has none), the shares become the base-year shares, and the sector's
 * own series is their sum. `labels` names sub-sectors the scenario lacks (e.g. aviation and shipping in an older one).
 */
export function applyDemandRows(
  scenario: DemandScenario,
  rows: DemandRow[],
  labels: Record<string, string> = {},
  subKeys: Record<string, string[]> = {},
): { scenario: DemandScenario; report: DemandImportReport } {
  const { baseYear, horizonYear } = scenario;
  const keys = new Set(scenario.sectors.flatMap((s) => [s.key, ...(s.subSectors ?? []).map((x) => x.key)]));
  for (const subs of Object.values(subKeys)) for (const k of subs) keys.add(k);
  const data = new Map<string, Yearly>();
  const unmatched = new Set<string>();
  const badUnits = new Set<string>();
  let minYear = Infinity;
  let maxYear = -Infinity;
  for (const row of rows) {
    const carrier = carrierOfFuel(row.fuel);
    if (carrier === null || !Number.isFinite(row.value) || !Number.isFinite(row.year)) continue;
    const perUnit = joulesPerUnit(row.units);
    if (perUnit === undefined) {
      badUnits.add(row.units);
      continue;
    }
    const key = targetOf(row, keys);
    if (!key) {
      unmatched.add([row.sector, row.subSector, row.domain, row.subDomain].filter(Boolean).join(' / '));
      continue;
    }
    minYear = Math.min(minYear, row.year);
    maxYear = Math.max(maxYear, row.year);
    const m = data.get(key) ?? new Map();
    const p = m.get(row.year) ?? zeroPoint(row.year);
    p[carrier] += Math.max(0, row.value) * perUnit;
    m.set(row.year, p);
    data.set(key, m);
  }

  const matched: string[] = [];
  const missing: string[] = [];
  const sectors = scenario.sectors.map((s) => {
    const catalogSubs = subKeys[s.key] ?? [];
    const subList: SubSector[] = [...(s.subSectors ?? [])];
    for (const k of catalogSubs) {
      if (!subList.some((x) => x.key === k) && data.has(k)) {
        subList.push({ key: k, label: labels[k] ?? k, elecShare: 0, fuelShare: 0 });
      }
    }
    if (subList.some((x) => data.has(x.key))) {
      const series = subList.map((x) => {
        const m = data.get(x.key);
        if (m) matched.push(x.key);
        return m ? toSeries(m, baseYear, horizonYear) : [zeroPoint(baseYear)];
      });
      const total = sumSeries(series);
      const at = (c: SeriesCarrier) => seriesAt(total, baseYear, c);
      const share = (i: number, c: SeriesCarrier) => (at(c) > 0 ? seriesAt(series[i], baseYear, c) / at(c) : 0);
      const subSectors = subList.map((x, i) => {
        const { growthRate: _g, ...rest } = x;
        void _g;
        return {
          ...rest,
          elecShare: share(i, 'electricity'),
          fuelShare: at('fuels') > 0 ? share(i, 'fuels') : share(i, 'gas'),
          series: series[i],
        };
      });
      return { ...onSeries(s, total, baseYear), subSectors };
    }
    const m = data.get(s.key);
    if (!m) {
      missing.push(s.key);
      return s;
    }
    matched.push(s.key);
    return onSeries(s, toSeries(m, baseYear, horizonYear), baseYear);
  });
  return {
    scenario: { ...scenario, sectors },
    report: {
      matched,
      missing,
      unmatched: [...unmatched],
      badUnits: [...badUnits],
      years: Number.isFinite(minYear) ? [minYear, maxYear] : null,
    },
  };
}

/** The longest scenario name an imported workbook may give (the file's name, cut). */
export const IMPORTED_NAME_MAX = 100;

/**
 * An imported scenario ready for the store: named after the file (cut to `IMPORTED_NAME_MAX`, the scenario's own name
 * when the file has none) and checked against the same schema as a scenario file. Throws `Error` with the first
 * problem's path and message, so a bad workbook never reaches the store.
 */
export function finishImport(scenario: DemandScenario, fileName: string): DemandScenario {
  const name = fileName.replace(/\.xlsx$/i, '').trim().slice(0, IMPORTED_NAME_MAX) || scenario.name;
  const parsed = DemandScenarioSchema.safeParse({ ...scenario, name });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`${issue.path.join('.') || '(root)'}: ${issue.message}`);
  }
  return parsed.data;
}

/** The workbook labels a dashboard sector or sub-sector is written under: English and Hebrew. */
interface RowLabels {
  en: [string, string, string, string];
  he: [string, string, string, string];
}

/** How each known key is written (each maps back to the same key through RULES). */
const EXPORT_LABELS: Record<string, RowLabels> = {
  residential: { en: ['Buildings', 'Buildings', 'Household', 'Household Electricity'], he: ['מבנים', 'מבנים', 'משקי בית', ''] },
  heatCoolResidential: {
    en: ['Buildings', 'Buildings', 'Household', 'Household Heating'],
    he: ['מבנים', 'מבנים', 'משקי בית', 'חימום משקי בית'],
  },
  commercial: { en: ['Buildings', 'Buildings', 'Commercial', 'Commercial Electricity'], he: ['מבנים', 'מבנים', 'מסחרי', ''] },
  heatCoolCommercial: {
    en: ['Buildings', 'Buildings', 'Commercial', 'Commercial Heating'],
    he: ['מבנים', 'מבנים', 'מסחרי', 'חימום מסחר'],
  },
  industry: { en: ['Industry', 'Industry', 'Industry', 'Industrial Electricity'], he: ['תעשייה', 'תעשייה', 'תעשייה', ''] },
  industrialHeat: {
    en: ['Industry', 'Industry', 'Industry', 'Industrial Heating'],
    he: ['תעשייה', 'תעשייה', 'תעשייה', 'חימום תעשייתי'],
  },
  ai: { en: ['Other', 'Data Centres', 'Data Centres', 'Data Centres Electricity'], he: ['אחר', 'דאטה-סנטרים', 'דאטה-סנטרים', ''] },
  water: { en: ['Other', 'Water', 'Desalination', 'Water Electricity'], he: ['אחר', 'מים', 'התפלה', ''] },
  agri: {
    en: ['Other', 'Agriculture', 'Agriculture Operations', 'Agriculture Electricity'],
    he: ['אחר', 'חקלאות', 'פעילות חקלאית', ''],
  },
  pa: {
    en: ['Other', 'West Bank', 'West Bank Infrastructure', 'West Bank Electricity'],
    he: ['אחר', 'רשות פלסטינית', 'תשתיות הרשות הפלסטינית', ''],
  },
  transportPrivate: { en: ['Transportation', 'Ground', 'Car', 'Private'], he: ['תחבורה', 'קרקעית', 'רכב פרטי', 'פרטי'] },
  transportPublic: {
    en: ['Transportation', 'Ground', 'Public Transport', 'Public Transport'],
    he: ['תחבורה', 'קרקעית', 'תחבורה ציבורית', 'תחבורה ציבורית'],
  },
  transportFreight: { en: ['Transportation', 'Ground', 'Freight', 'Freight'], he: ['תחבורה', 'קרקעית', 'הובלה', 'הובלה'] },
  transportAgri: { en: ['Transportation', 'Ground', 'Special', 'Special'], he: ['תחבורה', 'קרקעית', 'רכב מיוחד', 'רכב מיוחד'] },
  transportHeavy: {
    en: ['Transportation', 'Ground', 'Heavy equipment', 'Heavy equipment'],
    he: ['תחבורה', 'קרקעית', 'ציוד מכני הנדסי', 'ציוד מכני הנדסי'],
  },
  transportAviation: { en: ['Transportation', 'Aviation', 'Flights', 'Flights'], he: ['תחבורה', 'תעופה', 'טיסות', 'טיסות'] },
  transportShipping: { en: ['Transportation', 'Shipping', 'Ship', 'Ship'], he: ['תחבורה', 'ספנות', 'ספינות', 'ספינות'] },
};

/** The Fuel cell of each carrier: [English, Hebrew]. */
const FUEL_LABELS: Record<SeriesCarrier, [string, string]> = {
  electricity: ['Electricity', 'חשמל'],
  fuels: ['Fuels', 'דלקים'],
  gas: ['Natural Gas', 'גז טבעי'],
};

/** A row of the output workbook: the 17 columns in DEMAND_COLUMNS order. */
export type DemandSheetRow = (string | number)[];

/**
 * A scenario as workbook rows: every sector (or, for a sector with sub-sectors, every sub-sector) and carrier, for every
 * year from the base year to the horizon, in TOE. The values are gross demand (before the efficiency and saving
 * measures), so reading the file back gives the same demand. A sector the rules don't know is written under Sector
 * "Dashboard" with its key as the Domain (it maps back to the same key). Carriers that are zero in every year are left out.
 */
export function demandRows(scenario: DemandScenario): DemandSheetRow[] {
  const { baseYear, horizonYear } = scenario;
  const years = yearRange(baseYear, horizonYear);
  const points = projectDemand(scenario);
  const ne = new Map(projectNonElectric(scenario, points).map((p) => [`${p.sector}|${p.year}`, p]));
  const out: DemandSheetRow[] = [];
  const emit = (key: string, label: string, carrier: SeriesCarrier, values: number[]) => {
    if (values.every((v) => v === 0)) return;
    // A sector the rules don't know: no rule matches 'Dashboard', so it maps back by its key in the Domain column.
    const l = EXPORT_LABELS[key] ?? { en: ['Dashboard', 'Dashboard', key, ''], he: ['דשבורד', 'דשבורד', label, ''] };
    const [fEn, fHe] = FUEL_LABELS[carrier];
    years.forEach((year, i) => {
      out.push([...l.en, '', fEn, 'TOE', ...l.he, '', '', fHe, '', year, values[i] / J_PER_TOE]);
    });
  };
  const neOf = (s: SectorDemand, c: 'fuels' | 'gas') => years.map((y) => ne.get(`${s.key}|${y}`)?.[c] ?? 0);
  for (const s of scenario.sectors) {
    const subs = s.subSectors ?? [];
    if (subs.length) {
      const fuels = neOf(s, 'fuels');
      const gas = neOf(s, 'gas');
      for (const sub of subs) {
        const share = (y: number, c: SeriesCarrier) => {
          if (s.series && sub.series) {
            const total = seriesAt(s.series, y, c);
            return total > 0 ? seriesAt(sub.series, y, c) / total : 0;
          }
          return sub.fuelShare;
        };
        emit(sub.key, sub.label, 'electricity', years.map((y) => subSectorEnergy(s, sub, y, baseYear, horizonYear)));
        emit(sub.key, sub.label, 'fuels', years.map((y, i) => fuels[i] * share(y, 'fuels')));
        emit(sub.key, sub.label, 'gas', years.map((y, i) => gas[i] * share(y, 'gas')));
      }
      continue;
    }
    emit(s.key, s.label, 'electricity', years.map((y) => sectorTotalEnergy(s, y, baseYear, horizonYear)));
    emit(s.key, s.label, 'fuels', neOf(s, 'fuels'));
    emit(s.key, s.label, 'gas', neOf(s, 'gas'));
  }
  return out;
}

/** A cell as text (numbers and empty cells included). */
const text = (v: unknown) => (v === null || v === undefined ? '' : String(v));

/** The sheet has no Year / Value / Fuel columns: it is not a demand sheet. */
export class MissingColumnsError extends Error {
  constructor() {
    super('missing columns');
  }
}

/** The rows of a demand sheet, and how many non-blank rows had no usable year or value. */
export interface ParsedDemandSheet {
  rows: DemandRow[];
  skipped: number;
}

/**
 * Rows from a sheet's cell values (first row = headers). Columns are found by their English header (Year and Value
 * also by their Hebrew one), so their order doesn't matter. Throws `MissingColumnsError` when the Year, Value or Fuel
 * column is missing. A row without a usable year or value is left out and counted in `skipped` (blank lines are not).
 */
export function parseDemandSheet(cells: unknown[][]): ParsedDemandSheet {
  const header = (cells[0] ?? []).map((h) => norm(text(h)));
  const col = (...names: string[]) => header.findIndex((h) => names.some((n) => norm(n) === h));
  const idx = {
    sector: col('Sector'),
    subSector: col('Sub Sector', 'SubSector'),
    domain: col('Domain'),
    subDomain: col('Sub Domain', 'SubDomain'),
    engine: col('Engine'),
    fuel: col('Fuel'),
    units: col('Units', 'Unit'),
    year: col('Year', 'שנה'),
    value: col('Value', 'ערך'),
  };
  if (idx.year < 0 || idx.value < 0 || idx.fuel < 0) throw new MissingColumnsError();
  const get = (r: unknown[], i: number) => (i < 0 ? '' : text(r[i]).trim());
  const rows: DemandRow[] = [];
  let skipped = 0;
  for (const r of cells.slice(1)) {
    if (r.every((c) => text(c).trim() === '')) continue; // a blank line is not a problem
    const yearText = get(r, idx.year);
    const year = Number(yearText);
    const valueText = get(r, idx.value);
    const value = typeof r[idx.value] === 'number' ? (r[idx.value] as number) : Number(valueText);
    // An empty Year cell is `Number('') = 0`, not a year: such a row (like one with no value) is skipped and counted.
    if (yearText === '' || !Number.isFinite(year) || valueText === '' || !Number.isFinite(value)) {
      skipped += 1;
      continue;
    }
    rows.push({
      sector: get(r, idx.sector),
      subSector: get(r, idx.subSector),
      domain: get(r, idx.domain),
      subDomain: get(r, idx.subDomain),
      engine: get(r, idx.engine),
      fuel: get(r, idx.fuel),
      units: get(r, idx.units),
      year: Math.round(year),
      value,
    });
  }
  return { rows, skipped };
}
