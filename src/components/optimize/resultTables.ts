import { he } from '../../i18n/he';
import { FINAL_USE_KEY } from '../../api/schemas';
import type { Cell, ParamTable } from './paramTables';
import { DISPLAY_YEAR_STEP, yearIndices } from './paramTables';
import type { RowIcon } from './RowLabel';

/** The measures of the run-results panel. */
export type ResultMeasure = 'capacity' | 'production' | 'emissions' | 'finalEnergy' | 'cost';

/** The key prefix of a final-energy row (an energy carrier, not a supply source). */
export const CARRIER_KEY = 'carrier:';

/** The key prefix of a cost row (a cost component, not a supply source). */
export const COST_KEY = 'cost:';

/** The cost components in table order (the fields of `RunResult.costBreakdown`). */
export const COST_COMPONENTS = ['capital', 'fixed', 'variable', 'fuel', 'salvage', 'carbon'] as const;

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
        s.key.startsWith(CARRIER_KEY) || s.key.startsWith(COST_KEY)
          ? { kind: 'sector', key: null }
          : { kind: 'source', key: s.key.startsWith(FINAL_USE_KEY) || s.key === 'total' ? null : s.key },
    ),
    { kind: 'total', key: null } as RowIcon,
  ];
  const title = measure === 'finalEnergy' ? `${t.measures[measure]} (${energyUnit})` : t.measures[measure];
  return { head: [title, ...keep.map((i) => String(years[i]))], rows, rowIcons };
}

/**
 * The cost table's rows: one per component, in billions of $ (discounted), from the run's `costBreakdown` (undefined for an older run:
 * no rows). The carbon row is left out of a run with no carbon charge. All rows add up to the solver's total including the carbon charge.
 */
export function costSeries(
  breakdown: Record<'year' | (typeof COST_COMPONENTS)[number], number>[] | undefined,
): ResultSeries[] {
  if (!breakdown?.length) return [];
  return COST_COMPONENTS.filter((c) => c !== 'carbon' || breakdown.some((r) => r.carbon !== 0)).map((c) => ({
    key: `${COST_KEY}${c}`,
    name: he.optimize.results.costComponents[c],
    values: breakdown.map((r) => r[c] / 1e9),
  }));
}
