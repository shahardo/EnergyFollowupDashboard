import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { baselineDemand, demandPresets } from '../data/baseline';
import { catalog } from '../data/catalog';
import { projectNonElectric } from '../model/carriers';
import { projectDemand, seriesAt } from '../model/demand';
import { J_PER_TOE } from '../model/units';
import type { DemandScenario } from '../schema';
import {
  DEMAND_COLUMNS,
  MissingColumnsError,
  applyDemandRows,
  demandRows,
  finishImport,
  IMPORTED_NAME_MAX,
  parseDemandSheet,
  targetOf,
  type DemandRow,
} from './demandWorkbook';
import { readDemandWorkbook, writeDemandWorkbook } from './demandWorkbookFile';

const row = (p: Partial<DemandRow>): DemandRow => ({
  sector: '',
  subSector: '',
  domain: '',
  subDomain: '',
  engine: '',
  fuel: 'Electricity',
  units: 'TOE',
  year: 2025,
  value: 0,
  ...p,
});
const subKeys = Object.fromEntries(
  catalog.sectors.filter((s) => s.subSectors).map((s) => [s.key, s.subSectors!.map((x) => x.key)]),
);

describe('seriesAt', () => {
  const s = [
    { year: 2025, electricity: 10, fuels: 0, gas: 0 },
    { year: 2030, electricity: 20, fuels: 5, gas: 0 },
  ];
  it('interpolates linearly and holds the ends', () => {
    expect(seriesAt(s, 2027, 'electricity')).toBe(14);
    expect(seriesAt(s, 2020, 'electricity')).toBe(10);
    expect(seriesAt(s, 2040, 'fuels')).toBe(5);
  });
});

describe('targetOf', () => {
  it('maps the workbook categories to sectors and sub-sectors', () => {
    const t = (sector: string, subSector: string, domain: string, subDomain: string) =>
      targetOf(row({ sector, subSector, domain, subDomain }));
    expect(t('Buildings', 'Buildings', 'Household', 'Household Heating')).toBe('heatCoolResidential');
    expect(t('Buildings', 'Buildings', 'Household', 'Household Electricity')).toBe('residential');
    expect(t('Industry', 'Industry', 'Industry', 'Industry Feedstock')).toBe('industry');
    expect(t('Other', 'Other', 'General Public Services', 'General Electricity')).toBe('commercial');
    expect(t('Other', 'West Bank', 'West Bank Infrastructue', 'West Bank Electricity')).toBe('pa');
    expect(t('Transportation', 'Ground', 'Car', 'Taxi')).toBe('transportPublic');
    expect(t('Transportation', 'Ground', 'Train', 'Cargo Train')).toBe('transportFreight');
    expect(t('transportation', 'aviation', 'flights', 'cargo flights')).toBe('transportAviation');
    expect(t('Space', 'Moon', 'Base', '')).toBeUndefined();
    expect(targetOf(row({ sector: 'Dashboard', subSector: 'Dashboard', domain: 'mine' }), new Set(['mine']))).toBe('mine');
  });
});

describe('applyDemandRows', () => {
  it('puts yearly data on the sectors it covers and keeps the others', () => {
    const rows = [
      row({ sector: 'Buildings', subSector: 'Buildings', domain: 'Household', year: 2025, value: 1e6 }),
      row({ sector: 'Buildings', subSector: 'Buildings', domain: 'Household', year: 2050, value: 2e6 }),
      row({ sector: 'Buildings', subSector: 'Buildings', domain: 'Household', fuel: 'Solar', value: 5e6 }),
      row({ sector: 'Space', subSector: 'Moon', value: 1 }),
      row({ sector: 'Industry', units: 'barrels', value: 1 }),
    ];
    const { scenario, report } = applyDemandRows(baselineDemand, rows);
    const res = scenario.sectors.find((s) => s.key === 'residential')!;
    expect(res.series).toEqual([
      { year: 2025, electricity: 1e6 * J_PER_TOE, fuels: 0, gas: 0 },
      { year: 2050, electricity: 2e6 * J_PER_TOE, fuels: 0, gas: 0 },
    ]);
    expect(res.growthRate).toBe(0);
    expect(res.baseEnergy).toBe(1e6 * J_PER_TOE);
    expect(report.matched).toEqual(['residential']);
    expect(report.unmatched).toEqual(['Space / Moon']);
    expect(report.badUnits).toEqual(['barrels']);
    expect(scenario.sectors.find((s) => s.key === 'ai')).toBe(baselineDemand.sectors.find((s) => s.key === 'ai'));
  });

  it('gives every sub-sector a series when the file covers any, with base-year shares', () => {
    const transport = (domain: string, fuel: string, value: number): DemandRow =>
      row({ sector: 'Transportation', subSector: 'Ground', domain, fuel, value });
    const { scenario } = applyDemandRows(baselineDemand, [
      transport('Car', 'Gasoline', 3),
      transport('Truck', 'Diesel', 1),
      transport('Car', 'Electricity', 1),
    ], {}, subKeys);
    const tr = scenario.sectors.find((s) => s.key === 'transport')!;
    expect(tr.subSectors!.map((s) => s.elecShare)).toEqual([1, 0, 0, 0, 0, 0, 0]);
    expect(tr.subSectors![0]!.fuelShare).toBe(0.75);
    expect(tr.subSectors!.every((s) => s.series)).toBe(true);
    expect(tr.nonElectric).toEqual({ fuels: 4 * J_PER_TOE, gas: 0, growthRate: 0 });
  });

  it('adds sub-sectors an older scenario lacks', () => {
    const old: DemandScenario = {
      ...baselineDemand,
      sectors: baselineDemand.sectors.map((s) =>
        s.key === 'transport' ? { ...s, subSectors: s.subSectors!.filter((x) => x.key !== 'transportAviation') } : s,
      ),
    };
    const { scenario } = applyDemandRows(
      old,
      [row({ sector: 'Transportation', subSector: 'Aviation', fuel: 'Jet Fuel', value: 2 })],
      { transportAviation: 'תעופה' },
      subKeys,
    );
    const subs = scenario.sectors.find((s) => s.key === 'transport')!.subSectors!;
    expect(subs.at(-1)).toMatchObject({ key: 'transportAviation', label: 'תעופה', fuelShare: 1 });
  });
});

/** Rows written by demandRows, read back as parsed rows (through the header cells, like a file). */
const readBack = (s: DemandScenario) => parseDemandSheet([[...DEMAND_COLUMNS], ...demandRows(s)]).rows;

describe('demandRows', () => {
  it.each(['low', 'medium', 'high'] as const)('writes the %s preset so reading it back gives the same demand', (p) => {
    const d = demandPresets[p];
    const back = applyDemandRows(d, readBack(d), {}, subKeys).scenario;
    const e1 = projectDemand(d);
    const e2 = projectDemand(back);
    e1.forEach((x, i) => expect(e2[i]!.energy / x.energy).toBeCloseTo(1, 9));
    const n1 = projectNonElectric(d, e1);
    const n2 = new Map(projectNonElectric(back, e2).map((x) => [`${x.sector}|${x.year}`, x]));
    for (const x of n1) {
      const y = n2.get(`${x.sector}|${x.year}`)!;
      expect(y.fuels).toBeCloseTo(x.fuels, -3);
      expect(y.gas).toBeCloseTo(x.gas, -3);
    }
  });
});

/** Loading ExcelJS and parsing the workbook takes seconds on a loaded or small CI machine; the default 5 s limit is too tight. */
const WORKBOOK_TIMEOUT = 30_000;

describe('the demand presets', () => {
  it('match the demand-model workbook (run `npm run import:demand` after changing it)', async () => {
    const { rows } = await readDemandWorkbook(readFileSync('data/demand-model-for-bi.xlsx').buffer as ArrayBuffer);
    const { scenario } = applyDemandRows(demandPresets.medium, rows, {}, subKeys);
    const want = new Map(scenario.sectors.map((s) => [s.key, s]));
    for (const s of demandPresets.medium.sectors) {
      const w = want.get(s.key)!;
      if (!w.series) continue;
      for (const pt of s.series!) {
        for (const c of ['electricity', 'fuels', 'gas'] as const) expect(Math.abs(pt[c] - seriesAt(w.series, pt.year, c))).toBeLessThan(1);
      }
    }
  }, WORKBOOK_TIMEOUT);

  it('a written workbook reads back to the same rows', async () => {
    const rows = demandRows(demandPresets.medium);
    const blob = await writeDemandWorkbook(rows);
    const { rows: back } = await readDemandWorkbook(await blob.arrayBuffer());
    expect(back).toHaveLength(rows.length);
    expect(back[0]).toEqual(readBack(demandPresets.medium)[0]);
  }, WORKBOOK_TIMEOUT);
});

describe('parseDemandSheet leaves out unusable rows', () => {
  const header = [...DEMAND_COLUMNS];
  const fuel = header.indexOf('Fuel');
  const yearCol = header.indexOf('Year');
  const valueCol = header.indexOf('Value');
  const make = (year: unknown, value: unknown) => {
    const r = new Array(header.length).fill('');
    r[fuel] = 'Electricity';
    r[yearCol] = year;
    r[valueCol] = value;
    return r;
  };

  it('an empty Year cell is skipped and counted, not read as year 0', () => {
    const parsed = parseDemandSheet([header, make('', 5), make(2030, 7), make('abc', 1)]);
    expect(parsed.rows.map((r) => r.year)).toEqual([2030]);
    expect(parsed.skipped).toBe(2);
  });

  it('a row with no value is counted, a blank line is not', () => {
    const parsed = parseDemandSheet([header, make(2030, ''), new Array(header.length).fill(''), make(2031, 3)]);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.skipped).toBe(1);
  });

  it('a sheet without the key columns is a MissingColumnsError', () => {
    expect(() => parseDemandSheet([['a', 'b']])).toThrow(MissingColumnsError);
  });
});

describe('finishImport', () => {
  it('names the scenario after the file (without .xlsx) and cuts a long name', () => {
    expect(finishImport(demandPresets.medium, 'my demand.xlsx').name).toBe('my demand');
    expect(finishImport(demandPresets.medium, `${'n'.repeat(500)}.xlsx`).name).toHaveLength(IMPORTED_NAME_MAX);
    expect(finishImport(demandPresets.medium, '.xlsx').name).toBe(demandPresets.medium.name); // nothing left of the name
  });

  it('refuses a scenario that does not pass the schema, naming the field', () => {
    const bad = structuredClone(demandPresets.medium);
    bad.sectors[0]!.loadFactor = 7;
    expect(() => finishImport(bad, 'x.xlsx')).toThrow(/loadFactor/);
  });
});
