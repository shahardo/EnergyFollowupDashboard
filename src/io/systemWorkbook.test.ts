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

  it('round-trips the emissions target (0 = net zero) and a removal price path', () => {
    const o: SystemOverrides = {
      emissionTarget: 0,
      cdrPrice: { points: [{ year: 2030, price: 0.2 }, { year: 2050, price: 0.08 }] },
    };
    const back = read(o);
    expect(back.emissionTarget).toBe(0);
    expect(back.cdrPrice?.points.map((p) => p.year)).toEqual([2030, 2050]);
    expect(back.cdrPrice?.points[1]!.price).toBeCloseTo(0.08, 12);
    expect(read({ emissionTarget: 0.2 }).emissionTarget).toBeCloseTo(0.2, 12);
    // an empty target cell is "no target"
    const rows = systemRows({ emissionTarget: 0.2 }, 2025, 2050).map((r) => (r[1] === 'emissionTarget' ? [r[0], r[1], r[2], '', r[4]] : r));
    const parsed = parseSystemRows(rows);
    expect(parsed.ok && parsed.overrides.emissionTarget).toBeFalsy();
  });

  it('a removal price above its range, or a target above 100%, makes the file invalid', () => {
    const rows = systemRows({}, 2025, 2050).map((r) => (r[1] === 'emissionTarget' ? [r[0], r[1], r[2], 150, r[4]] : r));
    expect(parseSystemRows(rows)).toEqual({ ok: false, reason: 'invalid' });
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

  it('writes the natural-gas limits in BCM, empty when there is none, and reads them back', () => {
    const rows = systemRows({ gasAnnualMax: 7.5e9, gasTotalMax: 4e11 }, 2025, 2050);
    expect(rows.find((r) => r[1] === 'gasAnnualMax')).toEqual([expect.any(String), 'gasAnnualMax', '', 7.5, 'BCM/y']);
    expect(rows.find((r) => r[1] === 'gasTotalMax')).toEqual([expect.any(String), 'gasTotalMax', '', 400, 'BCM']);
    expect(read({ gasAnnualMax: 7.5e9, gasTotalMax: 4e11 })).toEqual({ gasAnnualMax: 7.5e9, gasTotalMax: 4e11 });
    // no limit: an empty cell, which reads back as no override and is not counted as an unknown row
    const none = systemRows({}, 2025, 2050).find((r) => r[1] === 'gasTotalMax');
    expect(none?.[3]).toBe('');
    const r = parseSystemRows(systemRows({}, 2025, 2050));
    expect(r).toMatchObject({ ok: true, ignored: 0 });
    expect(read({ gasAnnualMax: 0 })).toEqual({ gasAnnualMax: 0 }); // a cap of 0 is a limit, not "empty"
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
