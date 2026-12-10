import { describe, expect, it } from 'vitest';
import { parseCsv, toCsv } from './csvExport';
import { parseRunNames, runsTable } from './runsTable';

const runs = [
  { id: 'a1', createdAt: '2026-01-02T10:00:00Z', seconds: 41.6 },
  { id: 'b2', createdAt: '2026-01-03T10:00:00Z' },
];

describe('runs table', () => {
  it('has a header and a row per run, with the staged names', () => {
    const t = runsTable(runs, { a1: 'בסיס', b2: '' }, () => 'חופשי', () => 'הסתיימה');
    expect(t[0]).toEqual(['מזהה', 'שם', 'נוצרה', 'מצב', 'סטטוס', 'שניות']);
    expect(t).toHaveLength(3);
    expect(t[1]![0]).toBe('a1');
    expect(t[1]![1]).toBe('בסיס');
    expect(t[1]![5]).toBe(42);
    expect(t[2]![5]).toBe('');
  });

  it('round-trips the names through CSV, also a name that starts with a formula character', () => {
    const t = runsTable(runs, { a1: '=sum, "x"', b2: 'ב' }, () => '', () => '');
    const names = parseRunNames(parseCsv(toCsv(t)));
    expect(names?.get('a1')).toBe('=sum, "x"');
    expect(names?.get('b2')).toBe('ב');
  });

  it('reads English headers and cell values from a workbook, and rejects a table without the columns', () => {
    expect([...(parseRunNames([['ID', 'Name'], [7, 5], ['x', null], ['', 'skipped']]) ?? [])]).toEqual([
      ['7', '5'],
      ['x', ''],
    ]);
    expect(parseRunNames([['a', 'b'], ['1', '2']])).toBeNull();
    expect(parseRunNames([])).toBeNull();
  });
});
