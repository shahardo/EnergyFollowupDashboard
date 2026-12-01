/**
 * Reading and writing demand workbooks (.xlsx) in the demand-model format (see `demandWorkbook.ts`). The spreadsheet
 * library is loaded on demand, so it isn't part of the main bundle.
 */
import { DEMAND_COLUMNS, parseDemandSheet, type DemandRow, type DemandSheetRow } from './demandWorkbook';

/** The sheet name of a written workbook (the same as the demand-model file's). */
export const DEMAND_SHEET = 'Demand for BI';

const loadExcel = async () => (await import('exceljs')).default;

/** A cell's plain value: formula results, rich text and hyperlinks become their text or number. */
function plain(v: unknown): unknown {
  if (v === null || typeof v !== 'object') return v;
  if (v instanceof Date) return v.getFullYear();
  const o = v as { result?: unknown; richText?: { text: string }[]; text?: string };
  if ('result' in o) return plain(o.result);
  if (o.richText) return o.richText.map((t) => t.text).join('');
  if (typeof o.text === 'string') return o.text;
  return '';
}

/**
 * The demand rows of a workbook: the first sheet that has Year, Value and Fuel columns. Throws when there is none.
 */
export async function readDemandWorkbook(data: ArrayBuffer): Promise<DemandRow[]> {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data);
  for (const ws of wb.worksheets) {
    const cells: unknown[][] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const values = row.values as unknown[];
      // ExcelJS rows are 1-based: index 0 is empty.
      cells.push(values.slice(1).map(plain));
    });
    try {
      return parseDemandSheet(cells);
    } catch {
      // Not a demand sheet: try the next one.
    }
  }
  throw new Error('no demand sheet');
}

/** A workbook (.xlsx bytes) with the given rows under the demand-model headers. */
export async function writeDemandWorkbook(rows: DemandSheetRow[]): Promise<Blob> {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(DEMAND_SHEET);
  ws.addRow([...DEMAND_COLUMNS]);
  ws.getRow(1).font = { bold: true };
  ws.addRows(rows);
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
