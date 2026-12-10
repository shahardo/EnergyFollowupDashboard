import { he } from '../i18n/he';
import { unprotectCell } from './csvExport';

/** The runs list as table rows (header first): id, name, created, mode, status, seconds. `names` are the (staged) names. */
export function runsTable(
  runs: { id: string; createdAt: string; seconds?: number | null }[],
  names: Record<string, string>,
  mode: (id: string) => string,
  status: (id: string) => string,
): (string | number)[][] {
  const h = he.optimize.files.head;
  return [
    [h.id, h.name, h.created, h.mode, h.status, h.seconds],
    ...runs.map((r) => [
      r.id,
      names[r.id] ?? '',
      new Date(r.createdAt).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }),
      mode(r.id),
      status(r.id),
      r.seconds == null ? '' : Math.round(r.seconds),
    ]),
  ];
}

const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());

/**
 * The names in a runs table (a CSV or a workbook sheet, header row first): run id → name, read from the columns headed
 * "מזהה" / "id" and "שם" / "name". Null when either column is missing. A leading `'` that the CSV writer adds in front
 * of text starting with `= + - @` (so Excel won't run it) is removed.
 */
export function parseRunNames(rows: unknown[][]): Map<string, string> | null {
  const h = he.optimize.files.head;
  const head = (rows[0] ?? []).map((c) => text(c).toLowerCase());
  const idCol = head.findIndex((c) => c === 'id' || c === h.id);
  const nameCol = head.findIndex((c) => c === 'name' || c === h.name);
  if (idCol < 0 || nameCol < 0) return null;
  const names = new Map<string, string>();
  for (const row of rows.slice(1)) {
    const id = text(row[idCol]);
    if (id) names.set(id, unprotectCell(text(row[nameCol])));
  }
  return names;
}
