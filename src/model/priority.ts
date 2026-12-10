import type { SupplyScenario, SupplySource } from '../schema';
import type { DemandTotal } from './demand';
import { autoFill, topUpEveryYear } from './autofill';
import { factorOf, sourceCo2, type SourceFactor } from './fuel';
import { computeSupply, sourceCapacity, type SupplyPoint } from './supply';
import { TRILEMMA_AXES, type TrilemmaScore } from './trilemma';
import { REPORT_EPS } from './constants';
import { sumByYear } from './math';
import { J_PER_TWH, W_PER_GW } from './units';

/** The priority axes: the three trilemma axes, and feasibility. */
export const PRIORITY_AXES = ['sustainability', 'affordability', 'security', 'feasibility'] as const;
/** One priority axis. */
export type PriorityAxis = (typeof PRIORITY_AXES)[number];
/** A weight for each axis (non-negative numbers; normalised to sum 1 in the calculation). */
export type PriorityWeights = Record<PriorityAxis, number>;

/** Weights normalised to sum 1. A sum of 0 (or negative) gives equal weights. */
export function normalizeWeights(w: PriorityWeights): PriorityWeights {
  const clean = PRIORITY_AXES.map((a) => Math.max(0, Number.isFinite(w[a]) ? w[a] : 0));
  const sum = clean.reduce((s, v) => s + v, 0);
  const out = {} as PriorityWeights;
  PRIORITY_AXES.forEach((a, i) => (out[a] = sum > 0 ? clean[i]! / sum : 1 / PRIORITY_AXES.length));
  return out;
}

/** A channel's score (0..10) by the weights: Σ weight × axis score, with feasibility (a fraction) converted to the 0..10 scale. */
export function meritScore(score: TrilemmaScore, w: PriorityWeights): number {
  const n = normalizeWeights(w);
  let sum = n.feasibility * (score.feasibility * 10);
  for (const a of TRILEMMA_AXES) sum += n[a] * score[a];
  return sum;
}

/** A channel's start-year range: the earliest (optimistic) and the realistic (conservative). */
export interface StartYearRange {
  earliest: number;
  realistic: number;
}

/** The (normalised) feasibility weight from which the start year is the realistic year. */
export const FEASIBILITY_WEIGHT_FULL = 0.5;

/**
 * The effective start year: from the earliest year (feasibility weight 0) to the realistic year (weight FEASIBILITY_WEIGHT_FULL and above), linearly,
 * rounded to a whole year. A realistic year earlier than the earliest counts as the earliest.
 */
export function effectiveStartYear(range: StartYearRange, feasibilityWeight: number): number {
  const f = Math.min(1, Math.max(0, feasibilityWeight) / FEASIBILITY_WEIGHT_FULL);
  const late = Math.max(range.earliest, range.realistic);
  return Math.round(range.earliest + (late - range.earliest) * f);
}

/**
 * The start-year range of every source that has one, read from the scenario: `earliestYear` is the optimistic start and
 * `realisticYear` the conservative one (missing = the same as the earliest). A source without `earliestYear` has no limit.
 */
export function startRangesOf(scenario: SupplyScenario): Record<string, StartYearRange> {
  const out: Record<string, StartYearRange> = {};
  for (const s of scenario.sources) {
    if (s.earliestYear === undefined) continue;
    out[s.key] = { earliest: s.earliestYear, realistic: Math.max(s.earliestYear, s.realisticYear ?? s.earliestYear) };
  }
  return out;
}

/**
 * The cap on each source's total power (W; null = none) the priority tool uses: the scenario's own `maxPower` when it
 * has one, else the sample potential in `fallback` (src/data/trilemma.ts). So there is one cap field to edit.
 */
export function capsOf(scenario: SupplyScenario, fallback: Record<string, number | null>): Record<string, number | null> {
  return Object.fromEntries(scenario.sources.map((s) => [s.key, s.maxPower ?? fallback[s.key] ?? null]));
}

/** The effective start year of each channel that has a range, by the normalised feasibility weight. */
function startYearsFor(ranges: Record<string, StartYearRange>, w: PriorityWeights): Record<string, number> {
  const f = normalizeWeights(w).feasibility;
  return Object.fromEntries(Object.entries(ranges).map(([k, r]) => [k, effectiveStartYear(r, f)]));
}

/** The parameters for building the ideal curve. */
export interface IdealOptions {
  weights: PriorityWeights;
  /** A channel whose feasibility is below this (a fraction) is not built anew. */
  minFeasibility: number;
  /** Early retirement: the existing fleet of a channel whose score is below this (0..10) falls to zero by retireByYear. 0 = no retirement. */
  retireBelow: number;
  /** The year in which the existing fleet of an early-retired channel reaches zero. */
  retireByYear: number;
  /** Cap on each channel's total power (W); null or missing = none. Replaces the scenario's own maxPower (see capsOf). */
  maxPower: Record<string, number | null>;
  /** The start-year range for each channel (new build only; the existing fleet is not affected). A channel that does not appear: no limit. */
  startYears?: Record<string, StartYearRange>;
}

/** One channel in the ranking. */
export interface RankedSource {
  key: string;
  merit: number;
  /** Feasibility above the threshold: the channel can receive new power. */
  eligible: boolean;
  /** It has an existing fleet, and its score is below the retirement threshold. */
  retiring: boolean;
}

/**
 * Ranks the channels by score, from high to low. On a tie the original order is kept.
 * retiring is marked only for a channel that has power in the base year.
 */
export function rankSources(
  sources: SupplySource[],
  scoreOf: (key: string) => TrilemmaScore,
  opts: Pick<IdealOptions, 'weights' | 'minFeasibility' | 'retireBelow'>,
  baseYear: number,
): RankedSource[] {
  return sources
    .map((s, i) => {
      const score = scoreOf(s.key);
      const merit = meritScore(score, opts.weights);
      return {
        i,
        key: s.key,
        merit,
        eligible: score.feasibility >= opts.minFeasibility,
        retiring: merit < opts.retireBelow && sourceCapacity(s, baseYear) > 0,
      };
    })
    .sort((a, b) => b.merit - a.merit || a.i - b.i)
    .map(({ key, merit, eligible, retiring }) => ({ key, merit, eligible, retiring }));
}

/**
 * The existing fleet: for each channel, its power in the base year, constant until its retireYear. A channel in retire falls linearly to zero
 * by retireByYear. The caps (maxPower) are replaced by the tool's caps. Exported for tests.
 */
export function existingFleet(
  scenario: SupplyScenario,
  baseYear: number,
  retire: Set<string>,
  retireByYear: number,
  maxPower: Record<string, number | null>,
): SupplyScenario {
  const sources = scenario.sources.map((s) => {
    const w0 = sourceCapacity(s, baseYear);
    const capacity =
      retire.has(s.key) && w0 > 0
        ? retireByYear > baseYear
          ? [
              { year: baseYear, power: w0 },
              { year: retireByYear, power: 0 },
            ]
          : [{ year: baseYear, power: 0 }]
        : [{ year: baseYear, power: w0 }];
    // A channel with no existing fleet is marked disabled: if the fill builds in it, it enables it with the addition only.
    const next: SupplySource = { ...s, enabled: w0 > 0, capacity };
    const cap = maxPower[s.key];
    if (cap === null || cap === undefined) delete next.maxPower;
    else next.maxPower = cap;
    return next;
  });
  return { ...scenario, sources };
}

/** What is left short in one year after building (all caps used up): energy (J) and peak (W). */
export interface Shortfall {
  year: number;
  energy: number;
  peak: number;
}

/** The result of idealSupply. */
export interface IdealResult {
  scenario: SupplyScenario;
  ranking: RankedSource[];
  /** New power (W) for each channel in the horizon year. */
  added: Record<string, number>;
  /** Channels whose existing fleet is retired early. */
  retired: string[];
  /** Years in which supply still does not cover demand (energy or peak). */
  shortfall: Shortfall[];
  /** The effective start year of each channel that has a year range. */
  startYear: Record<string, number>;
}

/** Negligible shortfall threshold (from rounding): 0.05 TWh and 0.05 GW. */
const SHORTFALL_ENERGY_EPS = 0.05 * J_PER_TWH;
const SHORTFALL_POWER_EPS = 0.05 * W_PER_GW;

/**
 * The first year any source has a capacity point in: the base year when the demand has no years. Throws when the
 * scenario has no capacity points either (there is no sensible year to start from, and the clock must not decide).
 */
function firstCapacityYear(scenario: SupplyScenario): number {
  const years = scenario.sources.flatMap((s) => s.capacity.map((p) => p.year));
  if (!years.length) throw new Error('idealSupply: the demand has no years and the scenario has no capacity points');
  return Math.min(...years);
}

/**
 * The ideal supply curve: start from the existing fleet (with early retirement of channels whose score is below the threshold), and build
 * all the new power with the auto-fill (autoFill) by the ranking: the energy gap in score order, then the peak gap,
 * first from firm sources, and in each channel only from its start year (startYearsFor). A retired channel stays in the ranking (usually at its end), so it is rebuilt only if the channels above it are not enough.
 * The result's fillPriority is the ranking (only channels above the feasibility threshold).
 */
export function idealSupply(
  demand: DemandTotal[],
  scenario: SupplyScenario,
  scoreOf: (key: string) => TrilemmaScore,
  opts: IdealOptions,
): IdealResult {
  const years = demand.map((d) => d.year);
  const baseYear = years[0] ?? firstCapacityYear(scenario);
  const ranking = rankSources(scenario.sources, scoreOf, opts, baseYear);
  const retired = ranking.filter((r) => r.retiring).map((r) => r.key);
  const fleet = existingFleet(scenario, baseYear, new Set(retired), opts.retireByYear, opts.maxPower);
  const fillPriority = ranking.filter((r) => r.eligible).map((r) => r.key);
  const startYear = startYearsFor(opts.startYears ?? {}, opts.weights);
  const fill = autoFill(demand, { ...fleet, fillPriority }, { startYear });
  // The fill works in anchor years; a small gap may remain between the anchors, and it is filled year by year.
  const filled = topUpEveryYear(demand, fill.scenario, { startYear });
  const last = years[years.length - 1] ?? baseYear;
  const added: Record<string, number> = {};
  for (const s of filled.sources) {
    const before = fleet.sources.find((f) => f.key === s.key)!;
    const add = sourceCapacity(s, last) - sourceCapacity(before, last);
    if (add > REPORT_EPS) added[s.key] = add;
  }

  const supply = computeSupply(filled, years);
  const shortfall: Shortfall[] = [];
  const supplyByYear = sumByYear(
    supply,
    () => ({ energy: 0, firm: 0 }),
    (t, p) => {
      t.energy += p.energy;
      t.firm += p.firmPower;
    },
  );
  for (const d of demand) {
    const { energy, firm } = supplyByYear.get(d.year) ?? { energy: 0, firm: 0 };
    const gapEnergy = d.energy - energy;
    const gapPower = d.peak - firm;
    if (gapEnergy > SHORTFALL_ENERGY_EPS || gapPower > SHORTFALL_POWER_EPS) {
      shortfall.push({ year: d.year, energy: Math.max(0, gapEnergy), peak: Math.max(0, gapPower) });
    }
  }
  return { scenario: filled, ranking, added, retired, shortfall, startYear };
}

/** The mix metrics in one year. */
export interface MixMetrics {
  year: number;
  /** The trilemma and feasibility scores of the mix: an energy-weighted average. */
  score: TrilemmaScore;
  /** Emissions (kg CO₂eq). */
  co2: number;
}

/**
 * The mix metrics for each year: the trilemma and feasibility score (energy-weighted; storage, with no energy, is not counted) and the emissions.
 * A year with no generation gets a score of 0. `factor`: the emission factors by key (the scenario's factorsOf).
 */
export function mixMetrics(
  points: SupplyPoint[],
  scoreOf: (key: string) => TrilemmaScore,
  factor: (key: string) => SourceFactor = factorOf,
): MixMetrics[] {
  const byYear = new Map<number, { energy: number; co2: number; s: TrilemmaScore }>();
  for (const p of points) {
    const t = byYear.get(p.year) ?? {
      energy: 0,
      co2: 0,
      s: { security: 0, affordability: 0, sustainability: 0, feasibility: 0 },
    };
    const sc = scoreOf(p.source);
    t.energy += p.energy;
    t.co2 += sourceCo2(factor(p.source), p.energy);
    t.s.security += sc.security * p.energy;
    t.s.affordability += sc.affordability * p.energy;
    t.s.sustainability += sc.sustainability * p.energy;
    t.s.feasibility += sc.feasibility * p.energy;
    byYear.set(p.year, t);
  }
  return [...byYear.entries()].map(([year, { energy, co2, s }]) => {
    const k = energy > 0 ? 1 / energy : 0;
    return {
      year,
      co2,
      score: {
        security: s.security * k,
        affordability: s.affordability * k,
        sustainability: s.sustainability * k,
        feasibility: s.feasibility * k,
      },
    };
  });
}
