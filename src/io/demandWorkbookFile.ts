/**
 * Reading and writing demand workbooks (.xlsx) in the demand-model format (see `demandWorkbook.ts`). The spreadsheet
 * library is loaded on demand, so it isn't part of the main bundle.
 */
import {
  DEMAND_COLUMNS,
  MissingColumnsError,
  parseDemandSheet,
  type DemandSheetRow,
  type ParsedDemandSheet,
} from './demandWorkbook';
import { readSheets, writeSheet } from './xlsx';

/** The sheet name of a written workbook (the same as the demand-model file's). */
export const DEMAND_SHEET = 'Demand for BI';

/** None of the workbook's sheets has Year, Value and Fuel columns. */
export class NoDemandSheetError extends Error {
  constructor() {
    super('no demand sheet');
  }
}

/**
 * The demand rows of a workbook (and the count of rows left out): the first sheet that has Year, Value and Fuel
 * columns. Throws `NoDemandSheetError` when there is none; any other error (an unreadable file) is passed on.
 */
export async function readDemandWorkbook(data: ArrayBuffer): Promise<ParsedDemandSheet> {
  for (const cells of await readSheets(data)) {
    try {
      return parseDemandSheet(cells);
    } catch (e) {
      if (!(e instanceof MissingColumnsError)) throw e;
      // Not a demand sheet: try the next one.
    }
  }
  throw new NoDemandSheetError();
}

/** A workbook (.xlsx bytes) with the given rows under the demand-model headers. */
export function writeDemandWorkbook(rows: DemandSheetRow[]): Promise<Blob> {
  return writeSheet(DEMAND_SHEET, [[...DEMAND_COLUMNS], ...rows]);
}
