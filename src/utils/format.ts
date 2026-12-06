/** עיצוב מספרים, תאריכים וטקסט לתצוגה. */

/** מספר בעיצוב עברי, עם עד `digits` ספרות אחרי הנקודה (בלי אפסים מיותרים). */
export const fmt = (v: number, digits = 1) =>
  v.toLocaleString('he-IL', { maximumFractionDigits: digits, minimumFractionDigits: 0 });

/** אחוז שלם; ערך מתחת ל-100 שהיה מתעגל ל-100 מוצג עם ספרה אחת, כדי שכיסוי חסר לא ייראה מלא. */
export const fmtPct = (v: number) => `${fmt(v, v < 100 && v >= 99.5 ? 1 : 0)}%`;

/** קטע משמאל לימין (בידוד LTR, U+2066…U+2069) בתוך טקסט עברי, כדי שיחידה לא תקפוץ לפני המספר. */
export const ltr = (text: string) => `⁦${text}⁩`;

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** מנטרל HTML בטקסט שמגיע מהמשתמש או מקובץ, לפני שמכניסים אותו ל-HTML (למשל טולטיפ של ECharts). */
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);

/** Years as text with runs collapsed: [2031, 2032, 2033, 2036] → "2031–2033, 2036". */
export function yearRuns(years: number[]): string {
  const sorted = [...new Set(years)].sort((a, b) => a - b);
  const runs: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    runs.push(j > i ? `${sorted[i]}–${sorted[j]}` : String(sorted[i]));
    i = j + 1;
  }
  return runs.join(', ');
}
