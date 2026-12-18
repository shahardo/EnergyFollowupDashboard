import { describe, expect, it } from 'vitest';
import { sampleSystem } from '../data/lcoeSystem';
import { normalizeOverrides } from '../store/modelStore';
import type { SystemOverrides } from '../schema';
import { parseSystemRows, systemRows } from './systemWorkbook';

const read = (o: SystemOverrides) => {
  const r = parseSystemRows(systemRows(o, 2025, 2050));
  if (!r.ok) throw new Error(r.reason);
  return normalizeOverrides(r.overrides);
};

describe('system workbook', () => {
  it('the samples written out and read back are no override', () => {
    expect(read({})).toEqual({});
  });

  it('round-trips every kind of override', () => {
    const gas = sampleSystem.fuels[0]!.commodity;
    const o: SystemOverrides = {
      discountRate: 0.08,
      reserveMargin: 1.3,
      carbonPrice: {
        points: [
          { year: 2030, price: 0.05 },
          { year: 2050, price: 0.2 },
        ],
      },
      fuelPrices: { [gas]: sampleSystem.fuels[0]!.price * 2 },
      fuelPricesEnd: { [gas]: sampleSystem.fuels[0]!.price * 3 },
    };
    const back = read(o);
    expect(back.discountRate).toBeCloseTo(0.08, 12);
    expect(back.reserveMargin).toBeCloseTo(1.3, 12);
    expect(back.carbonPrice?.points.map((p) => p.year)).toEqual([2030, 2050]);
    expect(back.carbonPrice?.points[1]!.price).toBeCloseTo(0.2, 12);
    expect(back.fuelPrices?.[gas]).toBeCloseTo(o.fuelPrices![gas]!, 12);
    expect(back.fuelPricesEnd?.[gas]).toBeCloseTo(o.fuelPricesEnd![gas]!, 12);
  });

  it('skips unknown keys and fuels and counts them', () => {
    const rows = [
      ['פרמטר', 'מזהה', 'פריט', 'ערך', 'יחידה'],
      ['', 'discountRate', '', 7, '%'],
      ['', 'bogus', '', 1, ''],
      ['', 'fuelPrice', 'Unobtainium', 5, ''],
      ['', 'reserveMargin', '', 'abc', ''],
    ];
    const r = parseSystemRows(rows);
    expect(r).toMatchObject({ ok: true, rows: 1, ignored: 3 });
    if (r.ok) expect(r.overrides).toEqual({ discountRate: 0.07 });
  });

  it('rejects a value outside its range, and a sheet without the columns', () => {
    expect(parseSystemRows([['מזהה', 'ערך'], ['discountRate', 40]])).toEqual({ ok: false, reason: 'invalid' });
    expect(parseSystemRows([['id', 'name'], ['a', 'b']])).toEqual({ ok: false, reason: 'columns' });
  });
});
