/**
 * Reading and writing demand workbooks (.xlsx) in the demand-model format (see `demandWorkbook.ts`). The spreadsheet
 * library is loaded on demand, so it isn't part of the main bundle.
 */
import { DEMAND_COLUMNS, parseDemandSheet, type DemandRow, type DemandSheetRow } from './demandWorkbook';
import { readSheets, writeSheet } from './xlsx';

/** The sheet name of a written workbook (the same as the demand-model file's). */
export const DEMAND_SHEET = 'Demand for BI';

/**
 * The demand rows of a workbook: the first sheet that has Year, Value and Fuel columns. Throws when there is none.
 */
export async function readDemandWorkbook(data: ArrayBuffer): Promise<DemandRow[]> {
  for (const cells of await readSheets(data)) {
    try {
      return parseDemandSheet(cells);
    } catch {
      // Not a demand sheet: try the next one.
    }
  }
  throw new Error('no demand sheet');
}

/** A workbook (.xlsx bytes) with the given rows under the demand-model headers. */
export function writeDemandWorkbook(rows: DemandSheetRow[]): Promise<Blob> {
  return writeSheet(DEMAND_SHEET, [[...DEMAND_COLUMNS], ...rows]);
}
