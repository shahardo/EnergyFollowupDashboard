import { describe, expect, it } from 'vitest';
import { baselineDemand, baselineProjects, baselineSupply } from '../data/baseline';
import { demandTotals, projectDemand } from '../model/demand';
import { applyMeasures } from '../model/measures';
import { computeGap } from '../model/gap';
import { computeSupply } from '../model/supply';
import { yearRange } from '../model/years';
import { BOM, demandCsv, parseCsv, projectsCsv, supplyCsv, toCsv, unprotectCell } from './csvExport';

describe('csv', () => {
  it('quotes cells with commas and quotes, and rounds numbers', () => {
    expect(toCsv([['a,b', 'x"y', 1.23456]])).toBe(`${BOM}"a,b","x""y",1.235\r\n`);
  });
  it('neutralises text that Excel would run as a formula', () => {
    expect(toCsv([['=HYPERLINK("x")', '+1', '@a', 'ok', -5]])).toBe(`${BOM}"'=HYPERLINK(""x"")",'+1,'@a,ok,-5\r\n`);
  });
  it('builds demand and supply tables with one row per year', () => {
    const points = projectDemand(baselineDemand);
    const totals = demandTotals(points);
    const measured = applyMeasures(totals, { efficiency: 0.1, saving: 0 }, 2025, 2050);
    const d = demandCsv(points, measured, baselineDemand.sectors).split('\r\n');
    expect(d[0]).toContain('ביקוש נטו (TWh)');
    expect(d[0]!.startsWith(BOM + 'שנה,ביתי (TWh)')).toBe(true);
    expect(d[1]!.startsWith('2025,16.716,')).toBe(true);
    expect(d).toHaveLength(26 + 2);

    const years = yearRange(2025, 2050);
    const sp = computeSupply(baselineSupply, years);
    const s = supplyCsv(computeGap(totals, sp, baselineSupply), sp, baselineSupply.sources).split('\r\n');
    expect(s[0]).toContain('"סה""כ היצע (TWh)"');
    expect(s).toHaveLength(26 + 2);

    // Fuel and direct-gas bands are appended as extra TWh columns.
    const fuels = [{ year: 2025, source: 'gasDirect', power: 0, energy: 3.6e15, firmPower: 0 }];
    const withFuels = supplyCsv(computeGap(totals, sp, baselineSupply), sp, baselineSupply.sources, {
      points: fuels,
      label: (k) => `L-${k}`,
    }).split('\r\n');
    expect(withFuels[0]!.endsWith(',L-gasDirect (TWh)')).toBe(true);
    expect(withFuels[1]!.endsWith(',1')).toBe(true);
    expect(withFuels[2]!.endsWith(',0')).toBe(true);
  });
  it('builds a tasks table', () => {
    const rows = projectsCsv(baselineProjects.projects, baselineProjects.asOf, (k) => k).split('\r\n');
    expect(rows[0]!.startsWith(BOM + 'משימה,מקור אנרגיה')).toBe(true);
    expect(rows).toHaveLength(baselineProjects.projects.length + 2);
  });
});

describe('unprotectCell', () => {
  it('undoes the formula-protection apostrophe for display, only where it was added', () => {
    expect(unprotectCell("'=SUM(A1)")).toBe('=SUM(A1)');
    expect(unprotectCell("'+1")).toBe('+1');
    expect(unprotectCell("'@x")).toBe('@x');
    expect(unprotectCell("'quoted")).toBe("'quoted");
    expect(unprotectCell('plain')).toBe('plain');
  });

  it('a protected cell round-trips through the CSV text to what the user typed', () => {
    const csv = toCsv([['name'], ['=cmd|calc'], ['it\'s']]);
    expect(csv).toContain("'=cmd|calc"); // the file keeps the protection
    expect(parseCsv(csv).map((r) => r.map(unprotectCell))).toEqual([['name'], ['=cmd|calc'], ["it's"]]);
  });
});
