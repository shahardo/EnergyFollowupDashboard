/** The Y-axis scale: a "round" top for the axis, and the highest value a chart draws. Pure functions. */

/** A series in the chart: a value for each year (null = no value). */
interface Values {
  values: (number | null)[];
}

/** About how many intervals on the axis. */
const TARGET_INTERVALS = 5;
const STEPS = [1, 2, 2.5, 5, 10];

/**
 * A "round" axis top above v: a step of 1 / 2 / 2.5 / 5 × 10ᵏ so there are about five intervals, and the top is a multiple of the step.
 * Returns the top and the step (for the ticks). A non-positive value gets an axis of 0..1.
 */
export function niceAxisMax(v: number): { max: number; interval: number } {
  if (!(v > 0) || !Number.isFinite(v)) return { max: 1, interval: 0.2 };
  const raw = v / TARGET_INTERVALS;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = (STEPS.find((s) => s * mag >= raw - 1e-12) ?? 10) * mag;
  const max = Math.ceil(v / step - 1e-9) * step;
  return { max: +max.toPrecision(12), interval: +step.toPrecision(12) };
}

/**
 * The highest point a chart draws: in each year the sum of the stacked layers, the top of the reductions band (net + the layers),
 * and every line (demand, bounds, comparison).
 */
export function seriesMax(input: {
  stacked: Values[];
  reduction?: { net: number[]; layers: Values[] };
  lines?: (Values | undefined)[];
}): number {
  let max = 0;
  const n = Math.max(0, ...input.stacked.map((s) => s.values.length));
  for (let i = 0; i < n; i++) {
    max = Math.max(max, input.stacked.reduce((a, s) => a + Math.max(0, s.values[i] ?? 0), 0));
  }
  if (input.reduction) {
    input.reduction.net.forEach((v, i) => {
      max = Math.max(max, v + input.reduction!.layers.reduce((a, l) => a + Math.max(0, l.values[i] ?? 0), 0));
    });
  }
  for (const l of input.lines ?? []) for (const v of l?.values ?? []) if (v !== null) max = Math.max(max, v);
  return max;
}
