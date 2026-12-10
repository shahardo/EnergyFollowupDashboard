import type { SupplyScenario } from '../schema';
import { factorsOf, fuelGasVolume, sourceGasVolume } from './fuel';
import { sourceCapacity, type SupplyPoint } from './supply';
import { M3_PER_BCM } from './units';

/** The gas-burning power fleet in one year: the installed power (W) of the sources that burn natural gas. */
export interface GasFleetPoint {
  year: number;
  power: number;
}

/**
 * The installed power (W) of the gas-burning sources (gas, LNG, gas with CCS: `burnsGas`) in every year, after the
 * enable flags and retire years.
 */
export function gasFleet(scenario: SupplyScenario, years: number[]): GasFleetPoint[] {
  const factor = factorsOf(scenario.sources);
  const burning = scenario.sources.filter((s) => factor(s.key).burnsGas);
  return years.map((year) => ({ year, power: burning.reduce((sum, s) => sum + sourceCapacity(s, year), 0) }));
}

/** The highest point of a gas fleet (the first one on a tie); undefined for an empty list. */
export function peakGasFleet(fleet: GasFleetPoint[]): GasFleetPoint | undefined {
  let best: GasFleetPoint | undefined;
  for (const p of fleet) if (!best || p.power > best.power) best = p;
  return best;
}

/** A year's natural gas use for direct (non-power) purposes: final energy in J. */
export interface DirectGasPoint {
  year: number;
  energy: number;
}

/**
 * The cumulative natural gas use in BCM from the first year of the series through `upToYear` (inclusive): the gas burnt
 * for power by the sources in `power` (their delivered energy and plant efficiency) plus the direct gas.
 */
export function cumulativeGasBcm(
  scenario: SupplyScenario,
  power: SupplyPoint[],
  direct: DirectGasPoint[],
  upToYear: number,
): number {
  const factor = factorsOf(scenario.sources);
  let m3 = 0;
  for (const p of power) if (p.year <= upToYear) m3 += sourceGasVolume(factor(p.source), p.energy);
  for (const d of direct) if (d.year <= upToYear) m3 += fuelGasVolume('gasDirect', d.energy);
  return m3 / M3_PER_BCM;
}

/**
 * The years a KPI card shows, ascending: the target year and the horizon (one when they coincide). With `available`
 * (the years of a series) a year the series does not have is left out.
 */
export function kpiYears(targetYear: number, horizonYear: number, available?: readonly number[]): number[] {
  const years = [...new Set([targetYear, horizonYear])].sort((a, b) => a - b);
  return available ? years.filter((y) => available.includes(y)) : years;
}
