import { describe, expect, it } from 'vitest';
import { baselineSupply } from '../data/baseline';
import { he } from '../i18n/he';
import { parseTechnologyRows, techHeader, technologyRows } from './technologyWorkbook';

const sources = baselineSupply.sources;

describe('technology workbook', () => {
  it('has one row per source and reads back as no change', () => {
    const rows = technologyRows(sources);
    expect(rows).toHaveLength(sources.length + 1);
    const r = parseTechnologyRows(rows, sources);
    expect(r).toMatchObject({ ok: true, changed: 0, ignored: 0, badCells: 0 });
  });

  it('reads an edited cell as a patch in SI units', () => {
    const rows = technologyRows(sources).map((r) => [...r]);
    const head = rows[0]!;
    const row = rows[1]!;
    const key = String(row[1]);
    row[head.indexOf(techHeader('capitalCost'))] = 2000; // $/kW
    row[2] = 0; // off
    const r = parseTechnologyRows(rows, sources);
    if (!r.ok) throw new Error(r.reason);
    expect(r.changed).toBe(1);
    expect(r.patches[key]).toEqual({ capitalCost: 2, enabled: false });
  });

  it('clears a cap with a blank cell and clamps a share to 100%', () => {
    const rows = technologyRows(sources).map((r) => [...r]);
    const head = rows[0]!;
    const i = rows.findIndex((r, n) => n > 0 && r[head.indexOf(techHeader('maxPower'))] !== '');
    const row = rows[i]!;
    row[head.indexOf(techHeader('maxPower'))] = '';
    row[head.indexOf(techHeader('capacityFactor'))] = 250;
    const r = parseTechnologyRows(rows, sources);
    if (!r.ok) throw new Error(r.reason);
    const patch = r.patches[String(row[1])]!;
    expect('maxPower' in patch && patch.maxPower === undefined).toBe(true);
    expect(patch.capacityFactor).toBe(1);
  });

  it('counts unknown sources and bad cells, and rejects other sheets', () => {
    const h = he.assumptions.system.file.techHead;
    const rows = [
      [h.name, h.key, techHeader('capitalCost')],
      ['x', 'noSuchSource', 5],
      ['y', sources[0]!.key, 'abc'],
    ];
    expect(parseTechnologyRows(rows, sources)).toMatchObject({ ok: true, changed: 0, ignored: 1, badCells: 1 });
    expect(parseTechnologyRows([['מזהה', 'ערך'], ['discountRate', 5]], sources)).toEqual({ ok: false, reason: 'columns' });
  });
});
