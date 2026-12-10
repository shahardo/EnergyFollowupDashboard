/** A band in the chart: between a lower and an upper bound in each year (the data values, after stacking). */
export interface HoverBand {
  seriesIndex: number;
  lower: number[];
  upper: number[];
}

/** A line in the chart (demand, comparison): a value for each year, null = none. */
export interface HoverLine {
  seriesIndex: number;
  values: (number | null)[];
}

/** The value at fractional index f, on a straight line between the two adjacent years (as the chart draws it). null if one of the ends is missing. */
function lerpAt(values: (number | null)[], f: number): number | null {
  if (values.length === 0) return null;
  const i = Math.max(0, Math.min(values.length - 1, Math.floor(f)));
  const j = Math.min(values.length - 1, i + 1);
  const a = values[i];
  const b = values[j];
  if (a === null || a === undefined || b === null || b === undefined) return null;
  const t = Math.max(0, Math.min(1, f - i));
  return a + (b - a) * t;
}

/**
 * The series under the pointer: first a line within tolerance (in data units), then the band that contains the value.
 * The bands are checked in the order received (the first wins, for example the reductions band drawn above the stack).
 * f = the fractional index of the year, value = the Y-axis value at the pointer.
 */
export function pickHovered(
  bands: HoverBand[],
  lines: HoverLine[],
  f: number,
  value: number,
  tolerance: number,
): number | null {
  let best: { idx: number; d: number } | null = null;
  for (const l of lines) {
    const v = lerpAt(l.values, f);
    if (v === null) continue;
    const d = Math.abs(v - value);
    if (d <= tolerance && (best === null || d < best.d)) best = { idx: l.seriesIndex, d };
  }
  if (best) return best.idx;
  for (const b of bands) {
    const lo = lerpAt(b.lower, f);
    const hi = lerpAt(b.upper, f);
    if (lo === null || hi === null || hi - lo <= 1e-9) continue;
    if (value >= lo && value <= hi) return b.seriesIndex;
  }
  return null;
}

/** The band bounds of a stack: for each layer, from the sum below it up to the sum including it (null = 0). */
export function stackBands(base: number[] | null, layers: { seriesIndex: number; values: (number | null)[] }[]) {
  const n = layers[0]?.values.length ?? base?.length ?? 0;
  let acc = base ? base.slice() : new Array<number>(n).fill(0);
  return layers.map((l) => {
    const upper = acc.map((a, k) => a + (l.values[k] ?? 0));
    const band: HoverBand = { seriesIndex: l.seriesIndex, lower: acc, upper };
    acc = upper;
    return band;
  });
}
