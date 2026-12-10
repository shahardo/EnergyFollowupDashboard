/** A slider's range and step. */
export interface SliderRange {
  min: number;
  max: number;
  step: number;
}

/** A "round" step by the width of the range. */
const niceStep = (span: number) => (span <= 2 ? 0.05 : span <= 10 ? 0.1 : span <= 40 ? 0.5 : 1);

/**
 * A slider range with the base value exactly in its middle.
 * span is the distance from the base to each side: at least minSpan, and at least |base| (so that 15% gives 0..30%).
 * floor, if given, is the lower bound (for example 0 for power): then the range is floor..2×base, and the base is still in the middle.
 */
export function centeredRange(base: number, minSpan: number, floor?: number): SliderRange {
  if (!Number.isFinite(base)) base = 0; // a NaN / Infinity base never gives NaN bounds
  let span = Math.max(minSpan, Math.abs(base));
  if (floor !== undefined && base - span < floor) {
    // Do not go below floor: the range is floor..2×base, and the base is still in the middle.
    // A base that sits on the floor (for example 0 GW) cannot be in the middle; then floor..floor+2×minSpan.
    if (base - floor <= 0) {
      const step0 = niceStep(minSpan);
      return { min: floor, max: floor + 2 * minSpan, step: step0 };
    }
    span = base - floor;
  }
  const step = niceStep(span);
  const round = (v: number) => Math.round(v / step) * step;
  span = floor !== undefined ? span : Math.max(step, round(span));
  return { min: +(base - span).toFixed(4), max: +(base + span).toFixed(4), step };
}
