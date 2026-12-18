import { describe, expect, it } from 'vitest';
import { resultTable } from './resultTables';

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
