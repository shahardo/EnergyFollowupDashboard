import type { PriorityWeights } from '../model/priority';
import { fromGW } from '../model/units';
import type { TrilemmaScore } from '../schema';
import { catalog } from './catalog';

/**
 * The sample trilemma scores of every supply channel (estimates only): security, affordability, sustainability (0..10)
 * and feasibility in Israel (a fraction, 0..1). They live on the catalogue's sources (catalog.json); a channel not
 * listed gets the values of `other`.
 */
export const trilemmaScores: Record<string, TrilemmaScore> = Object.fromEntries(
  catalog.sources.map((s) => [s.key, s.trilemma]),
);

/** A channel's scores by source key; an unknown channel gets the values of "other". */
export const scoreFor = (key: string): TrilemmaScore => trilemmaScores[key] ?? trilemmaScores.other!;

/**
 * The sample potential (max total power, W) of each channel in Israel by 2050, from the catalogue's `potentialGW`. The
 * priority tool uses it only for a channel whose scenario source has no `maxPower` of its own (see `capsOf`); the cap
 * itself is edited on the scenario's source. null = no cap. Coal: 0, i.e. no new build (only the existing fleet).
 */
export const defaultMaxPower: Record<string, number | null> = Object.fromEntries(
  catalog.sources.map((s) => [s.key, s.potentialGW === null ? null : fromGW(s.potentialGW)]),
);

/** Ready-made weight sets for the priority tool (in percent). */
export const weightPresets: Record<'climate' | 'balanced' | 'security', PriorityWeights> = {
  climate: { sustainability: 80, affordability: 10, security: 10, feasibility: 0 },
  balanced: { sustainability: 25, affordability: 25, security: 25, feasibility: 25 },
  security: { sustainability: 10, affordability: 20, security: 60, feasibility: 10 },
};

/** The default weights. */
export const defaultWeights: PriorityWeights = {
  sustainability: 70,
  affordability: 10,
  security: 10,
  feasibility: 10,
};
