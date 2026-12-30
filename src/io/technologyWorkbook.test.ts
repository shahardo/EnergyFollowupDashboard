import { describe, expect, it } from 'vitest';
import { baselineSupply } from '../data/baseline';
import { he } from '../i18n/he';
import { initialPowerHeader, parseTechnologyRows, techHeader, technologyRows } from './technologyWorkbook';

const sources = baselineSupply.sources;
const BASE = 2025;
const HORIZON = 2050;
const parse = (rows: unknown[][]) => parseTechnologyRows(rows, sources, BASE, HORIZON);

describe('technology workbook', () => {
  it('has one row per source and reads back as no change', () => {
    const rows = technologyRows(sources, BASE);
    expect(rows).toHaveLength(sources.length + 1);
    const r = parse(rows);
    expect(r).toMatchObject({ ok: true, changed: 0, ignored: 0, badCells: 0 });
  });

  it('reads an edited cell as a patch in SI units', () => {
    const rows = technologyRows(sources, BASE).map((r) => [...r]);
    const head = rows[0]!;
    const row = rows[1]!;
    const key = String(row[1]);
    row[head.indexOf(techHeader('capitalCost'))] = 2000; // $/kW
    row[2] = 0; // off
    const r = parse(rows);
    if (!r.ok) throw new Error(r.reason);
    expect(r.changed).toBe(1);
    expect(r.patches[key]).toEqual({ capitalCost: 2, enabled: false });
  });

  it('clears a cap with a blank cell and clamps a share to 100%', () => {
    const rows = technologyRows(sources, BASE).map((r) => [...r]);
    const head = rows[0]!;
    const i = rows.findIndex((r, n) => n > 0 && r[head.indexOf(techHeader('maxPower'))] !== '');
    const row = rows[i]!;
    row[head.indexOf(techHeader('maxPower'))] = '';
    row[head.indexOf(techHeader('capacityFactor'))] = 250;
    const r = parse(rows);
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
    expect(parse(rows)).toMatchObject({ ok: true, changed: 0, ignored: 1, badCells: 1 });
    expect(parse([['מזהה', 'ערך'], ['discountRate', 5]])).toEqual({ ok: false, reason: 'columns' });
  });

  it('exports the base-year fleet in GW and reads an edit back as new capacity points', () => {
    const rows = technologyRows(sources, BASE).map((r) => [...r]);
    const col = rows[0]!.indexOf(initialPowerHeader());
    expect(col).toBeGreaterThan(2);
    const gas = rows.findIndex((r) => r[1] === 'gas');
    const gasSource = sources.find((s) => s.key === 'gas')!;
    const before = Number(rows[gas]![col]);
    expect(before).toBeGreaterThan(0);
    rows[gas]![col] = before + 2;
    const r = parse(rows);
    if (!r.ok) throw new Error(r.reason);
    expect(r.changed).toBe(1);
    const capacity = r.patches.gas!.capacity!;
    expect(capacity.find((p) => p.year === BASE)!.power).toBeCloseTo((before + 2) * 1e9, 3);
    expect(capacity.length).toBe(gasSource.capacity.length);
  });

  it('leaves the fleet alone for a blank or invalid initial-power cell', () => {
    const rows = technologyRows(sources, BASE).map((r) => [...r]);
    const col = rows[0]!.indexOf(initialPowerHeader());
    rows[1]![col] = '';
    rows[2]![col] = -3;
    expect(parse(rows)).toMatchObject({ ok: true, changed: 0, badCells: 1 });
  });
});
