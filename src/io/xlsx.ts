/**
 * Reading and writing plain .xlsx workbooks through ExcelJS, which is loaded on demand so it isn't part of the main
 * bundle. Shared by the demand workbook (`demandWorkbookFile.ts`) and the runs list (`runsTable.ts` users).
 */

import { assertFileSize } from './fileLimits';

/** The MIME type of an .xlsx file. */
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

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

/** Every sheet of a workbook as rows of plain cell values (empty rows skipped), in sheet order. */
export async function readSheets(data: ArrayBuffer): Promise<unknown[][][]> {
  assertFileSize(data.byteLength); // a last guard for callers that read the bytes first
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data);
  return wb.worksheets.map((ws) => {
    const cells: unknown[][] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const values = row.values as unknown[];
      // ExcelJS rows are 1-based: index 0 is empty.
      cells.push(values.slice(1).map(plain));
    });
    return cells;
  });
}

/** A workbook (.xlsx bytes) with one sheet per entry: each sheet's first row is the bold, frozen header. */
export async function writeSheets(sheets: { name: string; rows: (string | number | null)[][] }[]): Promise<Blob> {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  for (const { name, rows } of sheets) {
    const ws = wb.addWorksheet(name);
    ws.addRows(rows);
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  }
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: XLSX_MIME });
}

/** A one-sheet workbook (.xlsx bytes): the first row is the bold, frozen header. */
export const writeSheet = (sheetName: string, rows: (string | number | null)[][]): Promise<Blob> =>
  writeSheets([{ name: sheetName, rows }]);
