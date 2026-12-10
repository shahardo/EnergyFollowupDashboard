import type { CapacityPoint, SupplyScenario, SupplySource } from '../schema';
import type { DemandTotal } from './demand';
import { FIRM_CREDIT_MIN, REPORT_EPS } from './constants';
import { computeGap } from './gap';
import { lerpSeries, roundUpPower } from './math';
import { computeSupply, interpolateCapacity, setCapacityAt, sourceCapacity } from './supply';
import { J_PER_TWH, SECONDS_PER_YEAR, W_PER_GW, energyOf } from './units';

/** The spacing (in years) between the anchor years of the fill. */
export const AUTOFILL_STEP_YEARS = 5;

/** Negligible threshold for energy (J) and power (W) in the fill: 1e-9 TWh and 1e-9 GW. */
const ENERGY_EPS = 1e-9 * J_PER_TWH;
const POWER_EPS = 1e-9 * W_PER_GW;

/** The result of autoFill: the updated scenario, and the addition per source. */
export interface AutoFillResult {
  scenario: SupplyScenario;
  /** The power (W) added to each source in the last year of the period. */
  added: Record<string, number>;
}

/** Options of autoFill and topUpEveryYear. */
export interface AutoFillOptions {
  /** The year supply starts for each channel: before it no new power is built in it. A channel that does not appear: no limit. */
  startYear?: Record<string, number>;
}

/** The anchor years of the fill: every 5 years from the base year, and the horizon year. */
export function autoFillYears(years: number[]): number[] {
  if (years.length === 0) return [];
  const first = years[0];
  const last = years[years.length - 1];
  const out = years.filter((y) => (y - first!) % AUTOFILL_STEP_YEARS === 0);
  if (out[out.length - 1] !== last) out.push(last!);
  return out;
}

const isRetired = (s: SupplySource, year: number) => s.retireYear !== undefined && year >= s.retireYear;

// ── The greedy step ──────────────────────────────────────────────────────

/**
 * The fill's greedy step for one year, shared by autoFill and the script that builds the ready-made scenarios:
 * first the energy gap, in the order of priority (sources with CF > 0); then the peak gap, first from
 * firm sources (FIRM_CREDIT_MIN) and only after them from sources with a low credit.
 * `grow(s, wanted)` adds up to wanted (W) to a source (within its cap) and returns how much was actually added.
 */
function fillGreedy(
  priority: SupplySource[],
  energyGapJ: number,
  peakGapW: number,
  grow: (s: SupplySource, wanted: number) => number,
): void {
  let energyGap = energyGapJ;
  let peakGap = peakGapW;
  for (const s of priority) {
    if (energyGap <= ENERGY_EPS) break;
    if (s.capacityFactor <= 0) continue;
    const w = grow(s, energyGap / (s.capacityFactor * SECONDS_PER_YEAR));
    energyGap -= energyOf(w, s.capacityFactor);
    peakGap -= w * s.capacityCredit;
  }
  const firm = priority.filter((s) => s.capacityCredit >= FIRM_CREDIT_MIN);
  const weak = priority.filter((s) => s.capacityCredit > 0 && s.capacityCredit < FIRM_CREDIT_MIN);
  for (const s of [...firm, ...weak]) {
    if (peakGap <= POWER_EPS) break;
    peakGap -= grow(s, peakGap / s.capacityCredit) * s.capacityCredit;
  }
}

// ── Fill (autoFill) ──────────────────────────────────────────────────────

/**
 * Greedy fill of the gap by fillPriority.
 * In each anchor year: first cover the energy gap (sources with CF > 0), then the peak gap:
 * first from firm sources (FIRM_CREDIT_MIN), and only after them from the other sources. Each source is limited by maxPower, if set.
 * Built power does not decrease: the addition in an anchor year is at least the addition in the previous anchor year.
 * A disabled source that received an addition is enabled, and its power is the addition only.
 * opts.startYear: before a channel's start year no new power is built in it (existing power is not affected).
 */
export function autoFill(demand: DemandTotal[], scenario: SupplyScenario, opts: AutoFillOptions = {}): AutoFillResult {
  const startOf = (s: SupplySource) => opts.startYear?.[s.key] ?? -Infinity;
  const years = demand.map((d) => d.year);
  const anchors = autoFillYears(years);
  const byKey = new Map(scenario.sources.map((s) => [s.key, s]));
  const priority = scenario.fillPriority.map((k) => byKey.get(k)).filter((s): s is SupplySource => !!s);

  const added = new Map<string, number>(priority.map((s) => [s.key, 0]));
  const addedAt = new Map<string, CapacityPoint[]>(priority.map((s) => [s.key, []]));

  const byYear = new Map(demand.map((d) => [d.year, d]));
  for (const y of anchors) {
    const d = byYear.get(y);
    if (!d) continue;
    // If a source's base power rose since the previous anchor, the accumulated addition is limited so that the total does not exceed maxPower.
    for (const s of priority) {
      if (s.maxPower === undefined) continue;
      // sourceCapacity already returns 0 for a disabled or retired source.
      const room = Math.max(0, s.maxPower - sourceCapacity(s, y));
      if ((added.get(s.key) ?? 0) > room) added.set(s.key, room);
    }
    const cap = (s: SupplySource) => (isRetired(s, y) ? 0 : sourceCapacity(s, y) + (added.get(s.key) ?? 0));

    const energyGap = d.energy - scenario.sources.reduce((sum, s) => sum + energyOf(cap(s), s.capacityFactor), 0);
    const peakGap = d.peak - scenario.sources.reduce((sum, s) => sum + cap(s) * s.capacityCredit, 0);

    fillGreedy(priority, energyGap, peakGap, (s, wanted) => {
      if (isRetired(s, y) || y < startOf(s)) return 0;
      const room = s.maxPower === undefined ? Infinity : Math.max(0, s.maxPower - cap(s));
      const w = Math.min(wanted, room);
      if (w <= 0) return 0;
      added.set(s.key, (added.get(s.key) ?? 0) + w);
      return w;
    });
    for (const s of priority) addedAt.get(s.key)!.push({ year: y, power: added.get(s.key) ?? 0 });
  }

  // A channel whose start year falls between two anchor years: the addition is 0 until the year before it, so the ramp does not start before the start year.
  for (const s of priority) {
    const pts = addedAt.get(s.key)!;
    const zeroYear = startOf(s) - 1;
    if (zeroYear > (anchors[0] ?? Infinity) && !pts.some((p) => p.year === zeroYear)) {
      pts.push({ year: zeroYear, power: 0 });
      pts.sort((a, b) => a.year - b.year);
    }
  }

  const addedOut: Record<string, number> = {};
  const sources = scenario.sources.map((s) => {
    const points = addedAt.get(s.key);
    const total = added.get(s.key) ?? 0;
    if (!points || total <= POWER_EPS) return s;
    addedOut[s.key] = total;
    // Round up to 0.01 GW, so the rounding does not leave a small gap.
    if (!s.enabled) {
      return { ...s, enabled: true, capacity: points.map((p) => ({ year: p.year, power: roundUpPower(p.power) })) };
    }
    const allYears = [...new Set([...s.capacity.map((p) => p.year), ...points.map((p) => p.year)])].sort(
      (a, b) => a - b,
    );
    return {
      ...s,
      capacity: allYears.map((year) => ({
        year,
        power: roundUpPower(interpolateCapacity(s.capacity, year) + interpolateCapacity(points, year)),
      })),
    };
  });

  return { scenario: { ...scenario, sources }, added: addedOut };
}

// ── Adjust (autoAdjust) ──────────────────────────────────────────────────

/** The result of autoAdjust: like autoFill, plus the reduction. */
export interface AutoAdjustResult extends AutoFillResult {
  /** The power (W) removed from each source in the last year of the period (when supply exceeded demand). */
  removed: Record<string, number>;
  /** The scale-down factor at each anchor year (1 = no scale-down). */
  factors: { year: number; k: number }[];
}

/**
 * Auto-adjust: first fill the gap (autoFill), then, in each anchor year where supply is above demand,
 * scale all the enabled sources down by the same ratio k, until the energy matches demand,
 * but not below 100% peak coverage: k = max(demand / supply, peak / firm power), and at most 1.
 * Between anchor years k moves linearly. Round up to 0.01 GW, so no gap opens.
 */
export function autoAdjust(demand: DemandTotal[], scenario: SupplyScenario): AutoAdjustResult {
  const filled = autoFill(demand, scenario);
  const years = demand.map((d) => d.year);
  const byYear = new Map(demand.map((d) => [d.year, d]));
  const anchors = autoFillYears(years);
  const factors = anchors.map((year) => {
    const d = byYear.get(year)!;
    let energy = 0;
    let firm = 0;
    for (const s of filled.scenario.sources) {
      const w = sourceCapacity(s, year);
      energy += energyOf(w, s.capacityFactor);
      firm += w * s.capacityCredit;
    }
    if (energy <= d.energy + ENERGY_EPS) return { year, k: 1 };
    const k = Math.max(d.energy / energy, firm > 0 ? d.peak / firm : 1);
    // A negligible surplus (for example from the fill's rounding up) does not justify a change.
    return { year, k: k > 0.999 ? 1 : k };
  });

  const removed: Record<string, number> = {};
  if (factors.every((f) => f.k === 1)) return { ...filled, removed, factors };

  // k between anchor years: the same linear interpolation as for the power points.
  const kAt = (year: number) => lerpSeries(factors, year, (f) => f.k);
  const last = years[years.length - 1];
  const sources = filled.scenario.sources.map((s) => {
    if (!s.enabled) return s;
    const allYears = [...new Set([...s.capacity.map((p) => p.year), ...anchors])].sort((a, b) => a - b);
    const capacity = allYears.map((year) => ({
      year,
      power: roundUpPower(interpolateCapacity(s.capacity, year) * kAt(year)),
    }));
    const r = sourceCapacity(s, last!) - sourceCapacity({ ...s, capacity }, last!);
    if (r > REPORT_EPS) removed[s.key] = r;
    return { ...s, capacity };
  });

  // An addition and a removal for the same source: show only the net change.
  const added = { ...filled.added };
  for (const [k, r] of Object.entries(removed)) {
    if (added[k] === undefined) continue;
    const net = added[k] - r;
    delete added[k];
    delete removed[k];
    if (net > REPORT_EPS) added[k] = net;
    else if (net < -REPORT_EPS) removed[k] = -net;
  }
  return { scenario: { ...filled.scenario, sources }, added, removed, factors };
}

// ── Yearly fill ──────────────────────────────────────────────────────────

/**
 * The fill adjusts only in anchor years (every 5 years). Here every year that still has a gap is filled, in the same greedy step
 * as the fill (fillGreedy), only from enabled sources, each up to its maxPower.
 * The addition is a new power point in that same year, above the line, so it only increases coverage in the adjacent years.
 */
export function topUpEveryYear(totals: DemandTotal[], s: SupplyScenario, opts: AutoFillOptions = {}): SupplyScenario {
  let cur = s;
  const first = totals[0]?.year ?? Infinity;
  for (const t of totals) {
    const g = computeGap([t], computeSupply(cur, [t.year]), cur)[0];
    const byKey = new Map(cur.sources.map((x) => [x.key, x]));
    const priority = cur.fillPriority.map((k) => byKey.get(k)).filter((x): x is SupplySource => !!x && x.enabled);
    fillGreedy(priority, g!.gapEnergy, g!.peakGap, (src, wanted) => {
      const start = opts.startYear?.[src.key] ?? -Infinity;
      if (t.year < start) return 0;
      const now = byKey.get(src.key)!;
      const w = sourceCapacity(now, t.year);
      const add = Math.min(wanted, Math.max(0, (src.maxPower ?? Infinity) - w));
      if (add <= POWER_EPS) return 0;
      // A point in the year before the start year, at the current value: the addition does not "leak" into the years before it.
      let points = now.capacity;
      if (start - 1 > first && start - 1 < t.year && !points.some((p) => p.year === start - 1)) {
        points = setCapacityAt(points, start - 1, interpolateCapacity(points, start - 1));
      }
      const next = { ...now, capacity: setCapacityAt(points, t.year, roundUpPower(w + add)) };
      byKey.set(src.key, next);
      cur = { ...cur, sources: cur.sources.map((x) => (x.key === src.key ? next : x)) };
      return add;
    });
  }
  return cur;
}
