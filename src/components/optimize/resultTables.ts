import { he } from '../../i18n/he';
import { FINAL_USE_KEY } from '../../api/schemas';
import type { Cell, ParamTable } from './paramTables';
import { DISPLAY_YEAR_STEP, yearIndices } from './paramTables';
import type { RowIcon } from './RowLabel';

/** The measures of the run-results panel. */
export type ResultMeasure = 'capacity' | 'production' | 'emissions' | 'finalEnergy';

/** The key prefix of a final-energy row (an energy carrier, not a supply source). */
export const CARRIER_KEY = 'carrier:';

/** One row of a result table: a source (or fuel group) with its value in each of the model's dashboard years. */
export interface ResultSeries {
  key: string;
  name: string;
  values: number[];
}

/**
 * The table of one measure: a row per source and a total row, a column per year. `allYears` false shows every
 * `DISPLAY_YEAR_STEP`-th year (and the last); true shows them all. The CSV builder passes `allYears = true`. `energyUnit` is the
 * unit of the final-energy table (the page's total-energy unit), written in its title.
 */
export function resultTable(
  series: ResultSeries[],
  years: number[],
  measure: ResultMeasure,
  allYears: boolean,
  energyUnit = '',
): ParamTable {
  const t = he.optimize.results;
  const keep = yearIndices(years, allYears ? 1 : DISPLAY_YEAR_STEP);
  const total = keep.map((i) => series.reduce((a, s) => a + (s.values[i] ?? 0), 0));
  const rows: Cell[][] = [
    ...series.map((s) => [s.name, ...keep.map((i) => s.values[i] ?? null)]),
    [t.total, ...total],
  ];
  const rowIcons = [
    ...series.map(
      (s): RowIcon =>
        s.key.startsWith(CARRIER_KEY)
          ? { kind: 'sector', key: null }
          : { kind: 'source', key: s.key.startsWith(FINAL_USE_KEY) || s.key === 'total' ? null : s.key },
    ),
    { kind: 'total', key: null } as RowIcon,
  ];
  const title = measure === 'finalEnergy' ? `${t.measures[measure]} (${energyUnit})` : t.measures[measure];
  return { head: [title, ...keep.map((i) => String(years[i]))], rows, rowIcons };
}
