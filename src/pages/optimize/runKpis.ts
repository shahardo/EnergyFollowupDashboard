import type { RunResult } from '../../api/client';
import { J_PER_M3_GAS, M3_PER_BCM } from '../../model/units';

/** Sources whose fuel imports come from abroad (domestic / pipeline gas and free waste are local supply, not imports). */
const IMPORTED_FUELS = ['lng', 'coal', 'importFossil', 'importClean', 'hydrogenImport'];
/** The clean part of the fuel mix: clean-fuel and hydrogen imports (the rest is the fossil import). */
const CLEAN_FUELS = ['importClean', 'hydrogenImport'];
/** The imported electricity source. */
const ELECTRICITY_IMPORT = 'importElectricity';

/** A run's `production` rows of one year. */
const rowsOf = (result: Pick<RunResult, 'production'>, year: number) => result.production.filter((p) => p.year === year);

/** The model's discounted cost (without the carbon charge) of one year, in $; 0 for a year the run does not have. */
export function yearCost(result: Pick<RunResult, 'cost'>, year: number): number {
  return result.cost.find((c) => c.year === year)?.discountedCost ?? 0;
}

/** The model's discounted cost (without the carbon charge) from the first year through `year` (inclusive), in $. */
export function cumulativeCost(result: Pick<RunResult, 'cost'>, year: number): number {
  return result.cost.filter((c) => c.year <= year).reduce((a, c) => a + c.discountedCost, 0);
}

/** The sources whose fuel import is natural gas: pipeline / domestic gas and LNG (`IMP_NaturalGas`, `IMP_LNG`). */
const GAS_SOURCES = ['gas', 'lng'];

/**
 * The natural gas the model uses from the first year through `year` (inclusive), in BCM: everything it imports of
 * natural gas and LNG, which feeds the power plants, the end-use gas technologies (direct use) and blue hydrogen.
 */
export function cumulativeGasBcm(result: Pick<RunResult, 'production'>, year: number): number {
  const joules = result.production
    .filter((p) => p.year <= year && GAS_SOURCES.includes(p.source))
    .reduce((a, p) => a + p.fuelImport, 0);
  return joules / J_PER_M3_GAS / M3_PER_BCM;
}

/**
 * The share (0..1) of the final-use fuel mix that is clean: clean-fuel and hydrogen imports over those plus the fossil
 * import, the same three channels as the plan tab's fuel mix. 0 when no fuel is imported.
 */
export function cleanFuelShare(result: Pick<RunResult, 'production'>, year: number): number {
  const rows = rowsOf(result, year);
  const fuel = (keys: string[]) => rows.filter((p) => keys.includes(p.source)).reduce((a, p) => a + p.fuelImport, 0);
  const clean = fuel(CLEAN_FUELS);
  const total = clean + fuel(['importFossil']);
  return total > 0 ? clean / total : 0;
}

/**
 * The share (0..1) of the energy the model supplies that is imported: LNG, coal, fossil and clean fuels, hydrogen and
 * electricity imports, over all fuel imports plus the electricity of sources that burn no fuel (so a fuel is counted once,
 * as the fuel and not again as the electricity made from it). `sources` says which sources burn a fuel (`inputFuel`).
 */
export function importedShare(
  result: Pick<RunResult, 'production'>,
  sources: readonly { key: string; inputFuel?: string }[],
  year: number,
): number {
  const rows = rowsOf(result, year);
  const fuelBurners = new Set(sources.filter((s) => s.inputFuel).map((s) => s.key));
  const fuelSupply = rows.reduce((a, p) => a + p.fuelImport, 0);
  const directPower = rows.filter((p) => !fuelBurners.has(p.source)).reduce((a, p) => a + p.electricity, 0);
  const supply = fuelSupply + directPower;
  const imported =
    rows.filter((p) => IMPORTED_FUELS.includes(p.source)).reduce((a, p) => a + p.fuelImport, 0) +
    rows.filter((p) => p.source === ELECTRICITY_IMPORT).reduce((a, p) => a + p.electricity, 0);
  return supply > 0 ? imported / supply : 0;
}
