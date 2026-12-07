import { flatCarbon, type LcoeSystem } from '../model/lcoe';
import energySystem from './energySystem.json';

/** The sample system assumptions the LCOE uses: discount rate, fuel import prices and the flat `emissionPenalty` ($/kg). */
export function defaultLcoeSystem(baseYear: number): LcoeSystem {
  const es = energySystem as unknown as {
    discountRate: number;
    emissionPenalty?: number;
    fuelImports: { commodity: string; price: number }[];
  };
  return {
    discountRate: es.discountRate,
    fuelPrices: Object.fromEntries(es.fuelImports.map((f) => [f.commodity, f.price])),
    carbonPrice: flatCarbon(es.emissionPenalty ?? 0, baseYear),
  };
}

/** What each catalogue source produces (`output`), by key: the LCOE table needs it to skip storage. */
export function sourceOutputs(sources: { key: string; output?: string }[]): Record<string, string | undefined> {
  return Object.fromEntries(sources.map((s) => [s.key, s.output]));
}
