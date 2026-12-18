import { describe, expect, it } from 'vitest';
import { costSeries, resultTable } from './resultTables';

const years = Array.from({ length: 26 }, (_, i) => 2025 + i);
const series = [
  { key: 'gas', name: 'גז', values: years.map((_, i) => i) },
  { key: 'solar', name: 'PV', values: years.map(() => 2) },
];

describe('resultTable', () => {
  it('shows every 5th year and the last by default, with a total row', () => {
    const t = resultTable(series, years, 'capacity', false);
    expect(t.head.slice(1)).toEqual(['2025', '2030', '2035', '2040', '2045', '2050']);
    expect(t.rows).toHaveLength(3);
    expect(t.rows.at(-1)).toEqual(['סה"כ', 2, 7, 12, 17, 22, 27]);
    expect(t.rowIcons).toHaveLength(3);
  });

  it('shows all years when asked', () => {
    const t = resultTable(series, years, 'production', true);
    expect(t.head).toHaveLength(27);
    expect(t.rows[0]!.slice(1)).toEqual(series[0]!.values);
  });

  it('keeps the last year when the range does not end on a step', () => {
    const t = resultTable([{ key: 'gas', name: 'g', values: [1, 2, 3, 4, 5, 6, 7] }], [2025, 2026, 2027, 2028, 2029, 2030, 2031], 'emissions', false);
    expect(t.head.slice(1)).toEqual(['2025', '2030', '2031']);
  });

  it('titles the final-energy table with its unit and gives carrier rows a generic icon', () => {
    const t = resultTable([{ key: 'carrier:חשמל', name: 'חשמל', values: [1, 2] }], [2025, 2050], 'finalEnergy', false, 'Mtoe');
    expect(t.head[0]).toBe('אנרגיה סופית (Mtoe)');
    expect(t.rowIcons![0]).toEqual({ kind: 'sector', key: null });
  });

  it('gives final-use rows no source icon', () => {
    const t = resultTable([{ key: '_finalUse:Hydrogen', name: 'מימן', values: [1] }], [2025], 'emissions', false);
    expect(t.rowIcons![0]).toEqual({ kind: 'source', key: null });
  });
});

describe('costSeries', () => {
  const rows = [
    { year: 2025, capital: 1e9, fixed: 2e9, variable: 0.5e9, fuel: 3e9, salvage: 0, carbon: 0 },
    { year: 2050, capital: 4e9, fixed: 1e9, variable: 0, fuel: 1e9, salvage: -2e9, carbon: 0 },
  ];

  it('gives a row per component in billions of $, without a carbon row when there is no carbon charge', () => {
    const s = costSeries(rows);
    expect(s.map((r) => r.key)).toEqual(['cost:capital', 'cost:fixed', 'cost:variable', 'cost:fuel', 'cost:salvage']);
    expect(s[0]!.values).toEqual([1, 4]);
    expect(s[4]!.values).toEqual([0, -2]);
  });

  it('adds the carbon row when a year has a carbon charge', () => {
    const s = costSeries([{ ...rows[0]!, carbon: 1e9 }, rows[1]!]);
    expect(s.at(-1)!.key).toBe('cost:carbon');
    expect(s.at(-1)!.values).toEqual([1, 0]);
  });

  it('is empty for an older run without a breakdown', () => {
    expect(costSeries(undefined)).toEqual([]);
  });

  it('builds a cost table whose total row is the year total, with generic icons', () => {
    const t = resultTable(costSeries(rows), [2025, 2050], 'cost', true);
    expect(t.head[0]).toBe('עלות מהוונת (מיליארד $)');
    expect(t.rows.at(-1)).toEqual(['סה"כ', 6.5, 4]);
    expect(t.rowIcons![0]).toEqual({ kind: 'sector', key: null });
  });
});
