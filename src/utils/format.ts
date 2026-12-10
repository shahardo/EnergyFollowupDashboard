/** Formatting of numbers, dates and text for display. */

/** A number in Hebrew formatting, with up to `digits` digits after the point (no needless zeros). */
export const fmt = (v: number, digits = 1) =>
  v.toLocaleString('he-IL', { maximumFractionDigits: digits, minimumFractionDigits: 0 });

/** A whole percent; a value below 100 that would round to 100 is shown with one digit, so a missing coverage does not look full. */
export const fmtPct = (v: number) => `${fmt(v, v < 100 && v >= 99.5 ? 1 : 0)}%`;

/** A left-to-right run (LTR isolate, U+2066…U+2069) inside Hebrew text, so a unit does not jump before the number. */
export const ltr = (text: string) => `⁦${text}⁩`;

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Neutralises HTML in text that comes from the user or a file, before it goes into HTML (for example an ECharts tooltip). */
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]!);

/** Years as text with runs collapsed: [2031, 2032, 2033, 2036] → "2031–2033, 2036". */
export function yearRuns(years: number[]): string {
  const sorted = [...new Set(years)].sort((a, b) => a - b);
  const runs: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j]! + 1) j++;
    runs.push(j > i ? `${sorted[i]}–${sorted[j]}` : String(sorted[i]));
    i = j + 1;
  }
  return runs.join(', ');
}
