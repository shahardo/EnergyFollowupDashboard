import type { SupplySource } from '../schema';
import { sumByYear } from './math';
import type { SupplyPoint } from './supply';
import { J_PER_M3_GAS, J_PER_TWH, KG_PER_MT } from './units';

/** Mt/TWh → kg/J. */
const perTWh = (mtPerTWh: number) => (mtPerTWh * KG_PER_MT) / J_PER_TWH;

/**
 * Defaults for a source without efficiency / emissionFactor / inputFuel (old files or an unknown key). The ready-made
 * scenarios carry the values themselves (src/data/policies). Efficiency by the IEA convention: solar, wind and electricity import 1,
 * nuclear 0.33, geothermal 0.1. Life-cycle emissions (IPCC AR5 medians), kg CO₂eq per J of electricity.
 */
const DEFAULT_EFFICIENCY: Record<string, number> = {
  gas: 0.5,
  lng: 0.5,
  coal: 0.38,
  importFossil: 0.4,
  importClean: 0.4,
  hydrogenImport: 0.5,
  other: 0.4,
  nuclear: 0.33,
  fusion: 0.33,
  geothermal: 0.1,
};
const DEFAULT_EMISSION: Record<string, number> = Object.fromEntries(
  Object.entries({
    gas: 0.49,
    lng: 0.55,
    coal: 0.82,
    importFossil: 0.65,
    other: 0.5,
    solar: 0.048,
    solarRooftop: 0.041,
    solarAgro: 0.048,
    wind: 0.011,
    geothermal: 0.038,
    nuclear: 0.012,
    fusion: 0.012,
    importClean: 0.05,
    hydrogenImport: 0.05,
  }).map(([k, v]) => [k, perTWh(v)]),
);
/** The fuels that are natural gas (for the gas consumption in m³). */
const GAS_FUELS = ['NaturalGas', 'LNG'];
const DEFAULT_GAS_SOURCES = ['gas', 'lng'];

/** The conversion factors of a supply source: efficiency, emissions per J, and whether it burns natural gas. */
export interface SourceFactor {
  efficiency: number;
  /** kg CO₂eq per J of output. */
  emissionFactor: number;
  burnsGas: boolean;
}

type FactorInput = Pick<SupplySource, 'key' | 'efficiency' | 'emissionFactor' | 'inputFuel'>;

/** A source's factors: its own values, and what is missing from the defaults by key. */
export function factorOf(s: FactorInput | string): SourceFactor {
  const src: FactorInput = typeof s === 'string' ? { key: s } : s;
  return {
    efficiency: src.efficiency ?? DEFAULT_EFFICIENCY[src.key] ?? 1,
    emissionFactor: src.emissionFactor ?? DEFAULT_EMISSION[src.key] ?? 0,
    burnsGas: src.inputFuel !== undefined ? GAS_FUELS.includes(src.inputFuel) : DEFAULT_GAS_SOURCES.includes(src.key),
  };
}

/** A function from the key to the factors, by the sources of a scenario (and an unknown key: the defaults). */
export function factorsOf(sources: FactorInput[]): (key: string) => SourceFactor {
  const map = new Map(sources.map((s) => [s.key, factorOf(s)]));
  return (key) => map.get(key) ?? factorOf(key);
}

/** The primary energy (J) of a source that produces energy (J) of electricity. */
export const sourcePrimaryEnergy = (f: SourceFactor, energy: number): number =>
  f.efficiency > 0 ? energy / f.efficiency : 0;

/** The gas consumption (m³) of a source that produces energy (J) of electricity; 0 for a source that is not gas. */
export const sourceGasVolume = (f: SourceFactor, energy: number): number =>
  f.burnsGas && f.efficiency > 0 ? energy / f.efficiency / J_PER_M3_GAS : 0;

/** The emissions (kg CO₂eq) of a source that produces energy (J) of electricity. */
export const sourceCo2 = (f: SourceFactor, energy: number): number => energy * f.emissionFactor;

/** The conversion ratios from electricity energy (J) to the other units, in the supply mix of one year. */
export interface FuelRatio {
  year: number;
  /** Primary energy (J) per J of electricity. */
  primaryPerJ: number;
  /** m³ of gas per J of electricity. */
  gasVolumePerJ: number;
  /** kg CO₂eq per J of electricity. */
  co2PerJ: number;
}

/** The conversion ratios of the supply mix in each year (0 in a year with no supply). They are used to convert the demand. */
export function fuelRatios(
  points: SupplyPoint[],
  years: number[],
  factor: (key: string) => SourceFactor = factorOf,
): FuelRatio[] {
  // The sums by year, in one pass over all the points.
  const sums = sumByYear(
    points,
    () => ({ energy: 0, primary: 0, gas: 0, co2: 0 }),
    (t, p) => {
      const f = factor(p.source);
      t.energy += p.energy;
      t.primary += sourcePrimaryEnergy(f, p.energy);
      t.gas += sourceGasVolume(f, p.energy);
      t.co2 += sourceCo2(f, p.energy);
    },
  );
  return years.map((year) => {
    const { energy, primary, gas, co2 } = sums.get(year) ?? { energy: 0, primary: 0, gas: 0, co2: 0 };
    return energy > 0
      ? { year, primaryPerJ: primary / energy, gasVolumePerJ: gas / energy, co2PerJ: co2 / energy }
      : { year, primaryPerJ: 0, gasVolumePerJ: 0, co2PerJ: 0 };
  });
}

/**
 * The combustion emissions of a fuel used directly (not for electricity generation), kg CO₂eq per J of final energy. Sample values:
 * fossil fuels (diesel / petrol) ~0.27 Mt/TWh, natural gas ~0.20, clean fuels and hydrogen by life cycle. An unknown key: 0.
 */
const FINAL_EMISSION_FACTOR: Record<string, number> = {
  importFossil: perTWh(0.27),
  gasDirect: perTWh(0.2),
  importClean: perTWh(0.05),
  hydrogenImport: perTWh(0.03),
};

/** The gas consumption (m³) of a fuel used directly: only direct natural gas (gasDirect). */
export const fuelGasVolume = (key: string, energy: number): number => (key === 'gasDirect' ? energy / J_PER_M3_GAS : 0);

/** The emissions (kg CO₂eq) of a fuel used directly. */
export const fuelCo2 = (key: string, energy: number): number => energy * (FINAL_EMISSION_FACTOR[key] ?? 0);
