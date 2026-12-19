import { describe, expect, it } from 'vitest';
import type { RunParameters } from '../../api/client';
import { cellText, formatNumber, paramTable, yearIndices } from './paramTables';

const params: RunParameters = {
  system: {
    modelId: 'm',
    runMode: 'free',
    region: 'ISRAEL',
    years: [2025, 2026],
    timeslices: { DAY: 0.5, NIGHT: 0.5 },
    discountRate: 0.05,
    reserveMargin: 1.15,
    emissionPenalty: 0,
    technologies: 2,
    commodities: 3,
  },
  demand: [
    { commodity: 'A', sector: 'a', label: 'א', values: [1, 2] },
    { commodity: 'B', sector: 'b', label: 'ב', values: [3, 4] },
  ],
  technologies: [
    {
      id: 'PWR_gas', group: 'supply', label: 'גז', source: 'gas', inputs: { NaturalGas: 2 }, outputs: ['Electricity'],
      capex: 1000, opexFixed: 25, opexVariable: 0.83, operatingLife: 30, capacityFactor: 0.9, reserveCredit: 0.95,
      residualCapacity: 11.25, capacityMax: { min: 0, max: 70 }, capacityMin: null, activityMin: null, activityMax: null,
      firstBuildYear: 2026, emission: 0.136,
    },
    {
      id: 'USE_X_ELEC', group: 'endUse', label: 'חימום', carrier: 'electricity', inputs: {}, outputs: ['X'],
      capex: null, opexFixed: null, opexVariable: null, operatingLife: null, capacityFactor: null, reserveCredit: null,
      residualCapacity: null, capacityMax: null, capacityMin: null, activityMin: null, activityMax: null,
      firstBuildYear: null, emission: null,
    },
  ],
  fuels: [{ commodity: 'LNG', source: 'lng', label: 'LNG', price: 9.5, earliestYear: 2030 }],
};

describe('paramTables', () => {
  it('an imported electricity source is listed under the import group, with its source icon', () => {
    const imp = { ...params.technologies[0]!, id: 'PWR_importElectricity', group: 'import', label: 'יבוא חשמל', source: 'importElectricity' } as const;
    const withImport: RunParameters = { ...params, technologies: [...params.technologies, imp] };
    expect(paramTable(withImport, 'technologies', 'supply').rows).toHaveLength(1);
    const shown = paramTable(withImport, 'technologies', 'import');
    expect(shown.rows).toHaveLength(1);
    expect(shown.rowIcons).toEqual([{ kind: 'source', key: 'importElectricity' }]);
  });

  it('demand has a column per year and a total row', () => {
    const t = paramTable(params, 'demand');
    expect(t.head.slice(1)).toEqual(['2025', '2026']);
    expect(t.rows.at(-1)?.slice(1)).toEqual([4, 6]);
  });

  it('shows every 5th year (and the last) of the per-year tables when asked, the total over the shown years', () => {
    const wide = {
      ...params,
      system: { ...params.system, years: [2025, 2026, 2027, 2028, 2029, 2030, 2031], carbonPrice: [0, 1, 2, 3, 4, 5, 6] },
      demand: [{ commodity: 'A', sector: 'transportAviation', label: 'א', values: [1, 2, 3, 4, 5, 6, 7] }],
    };
    expect(yearIndices(wide.system.years, 5)).toEqual([0, 5, 6]);
    expect(yearIndices(wide.system.years, 1)).toHaveLength(7);
    const d = paramTable(wide, 'demand', 'all', 5);
    expect(d.head.slice(1)).toEqual(['2025', '2030', '2031']);
    expect(d.rows[0]).toEqual(['א', 1, 6, 7]);
    expect(d.rows.at(-1)?.slice(1)).toEqual([1, 6, 7]);
    expect(d.rowIcons).toEqual([{ kind: 'sector', key: 'transportAviation' }, { kind: 'total', key: null }]);
    expect(paramTable(wide, 'carbon', 'all', 5).rows[0]!.slice(1)).toEqual([0, 5, 6]);
    expect(paramTable(wide, 'demand').rows[0]).toHaveLength(8);
  });

  it('technologies filter by group and label end uses with their carrier', () => {
    expect(paramTable(params, 'technologies', 'supply').rows).toHaveLength(1);
    const all = paramTable(params, 'technologies');
    expect(all.rows).toHaveLength(2);
    expect(all.rows[1]![0]).toBe('חימום · חשמל');
    expect(all.rows[0]![3]).toBe('NaturalGas ×2');
    expect(all.rows[0]![12]).toBe('0–70');
    expect(all.head).toHaveLength(all.rows[0]!.length);
    expect(all.rowIcons).toEqual([{ kind: 'source', key: 'gas' }, { kind: 'sector', key: null }]);
    expect(paramTable(params, 'fuels').rowIcons).toEqual([{ kind: 'source', key: 'lng' }]);
  });

  it('shows the carbon price as a per-year row, and a run from before the path as one value', () => {
    const rising = { ...params, system: { ...params.system, emissionPenalty: undefined, carbonPrice: [0, 25] } };
    expect(paramTable(rising, 'carbon')).toEqual({ head: ['מחיר פחמן ($/t) לפי שנה', '2025', '2026'], rows: [['מחיר פחמן', 0, 25]] });
    expect(paramTable(rising, 'system').rows.find((r) => r[0] === 'מחיר פחמן ($/t CO₂)')?.[1]).toBe('25');
    const long = { ...params, system: { ...params.system, years: [2025, 2026, 2027], carbonPrice: [0, 25, 150] } };
    expect(paramTable(long, 'system').rows.find((r) => r[0] === 'מחיר פחמן ($/t CO₂)')?.[1]).toBe('25 → 150');
    // `params` is a run made before the price became a path: emissionPenalty = 0, no per-year list
    expect(paramTable(params, 'carbon').rows).toEqual([['מחיר פחמן', 0]]);
    expect(paramTable({ ...params, system: { ...params.system, emissionPenalty: 50 } }, 'carbon').rows).toEqual([['מחיר פחמן', 50]]);
  });

  it('lists the emissions target and the removal price only for a run with a target', () => {
    const labels = (p: RunParameters) => paramTable(p, 'system').rows.map((r) => r[0]);
    expect(labels(params)).not.toContain('יעד פליטות נטו (% משנת הבסיס, בשנת האופק)');
    const withTarget = { ...params, system: { ...params.system, emissionTarget: 0.2, cdrPrice: [100, 80] } };
    const rows = paramTable(withTarget, 'system').rows;
    expect(rows.find((r) => r[0] === 'יעד פליטות נטו (% משנת הבסיס, בשנת האופק)')?.[1]).toBe('20%');
    expect(rows.find((r) => r[0] === 'מחיר הסרת פחמן ($/t CO₂)')?.[1]).toBe('100 → 80');
    // the per-year table gets a row for the removal price
    const rising = { ...withTarget, system: { ...withTarget.system, emissionPenalty: undefined, carbonPrice: [0, 25] } };
    expect(paramTable(rising, 'carbon').rows).toEqual([['מחיר פחמן', 0, 25], ['מחיר הסרת פחמן', 100, 80]]);
  });

  it('formats numbers by size', () => {
    expect(formatNumber(1234.56)).toBe('1,235');
    expect(formatNumber(1.234)).toBe('1.23');
    expect(formatNumber(0.0012345)).toBe('0.00123');
    expect(cellText(null)).toBe('—');
  });
});
