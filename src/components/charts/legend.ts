/** The charts' legend: two rows below the chart, with no scroll arrows. */

/** Divides the legend items into two rows: the first half (rounded up) in the top row. */
export function splitLegend<T>(items: readonly T[]): [T[], T[]] {
  const half = Math.ceil(items.length / 2);
  return [items.slice(0, half), items.slice(half)];
}

/**
 * The maximum text width at which a legend row fits in the available width.
 * `widths` are the text widths, `overhead` is what each item adds (a symbol and gaps).
 * Returns null if the row fits without shortening; otherwise a uniform cap, so only the long texts are shortened.
 */
export function legendTextCap(widths: readonly number[], available: number, overhead: number): number | null {
  const room = available - overhead * widths.length;
  const total = widths.reduce((a, b) => a + b, 0);
  if (total <= room) return null;
  if (room <= 0) return 0;
  // Water filling: the short texts stay whole, and the rest share the remaining width equally.
  const sorted = [...widths].sort((a, b) => a - b);
  let left = room;
  for (let i = 0; i < sorted.length; i++) {
    const cap = left / (sorted.length - i);
    if (sorted[i]! >= cap) return Math.floor(cap);
    left -= sorted[i]!;
  }
  return Math.floor(sorted[sorted.length - 1]!);
}
