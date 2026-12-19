import { flatCarbon, type CarbonPath, type LcoeSystem } from '../model/lcoe';
import { z } from 'zod';
import type { SystemOverrides } from '../schema';
import energySystem from './energySystem.json';

/** The part of energySystem.json the LCOE reads, checked when the app loads. */
const es = z
  .object({
    discountRate: z.number(),
    reserveMargin: z.number(),
    emissionPenalty: z.number().optional(),
    cdr: z.object({ price: z.number().nonnegative() }),
    fuelImports: z.array(z.object({ commodity: z.string(), source: z.string(), price: z.number() })),
  })
  .parse(energySystem);

/** The sample system assumptions the LCOE uses: discount rate, fuel import prices and the flat `emissionPenalty` ($/kg). */
export function defaultLcoeSystem(baseYear: number): LcoeSystem {
  return {
    discountRate: es.discountRate,
    fuelPrices: Object.fromEntries(es.fuelImports.map((f) => [f.commodity, f.price])),
    carbonPrice: flatCarbon(es.emissionPenalty ?? 0, baseYear),
  };
}

/** The sample values the "model assumptions" box compares its fields with. */
export const sampleSystem = {
  discountRate: es.discountRate,
  reserveMargin: es.reserveMargin,
  /** The sample flat carbon price ($/kg); the editor's "none" equals it when it is 0. */
  emissionPenalty: es.emissionPenalty ?? 0,
  /** The sample price of carbon dioxide removal ($/kg removed; 0.1 = $100/t), a flat path. */
  cdrPrice: es.cdr.price,
  /** The imported fuels, in file order, with the sample price ($/J). */
  fuels: es.fuelImports.map((f) => ({ commodity: f.commodity, price: f.price })),
};

/** The commodities whose price a run can override (the model's fuel imports). */
export const FUEL_COMMODITIES: ReadonlySet<string> = new Set(es.fuelImports.map((f) => f.commodity));

/**
 * The LCOE system of a run: the sample values with the overrides on top (the same merge as the server's
 * `effective_system`). A fuel with a horizon-year price (`fuelPricesEnd`) different from its base-year price gets a
 * linear price path from `baseYear` to `horizonYear`; without a horizon year the end prices are ignored.
 */
export function effectiveLcoeSystem(overrides: SystemOverrides, baseYear: number, horizonYear?: number): LcoeSystem {
  const sample = defaultLcoeSystem(baseYear);
  const known = Object.entries(overrides.fuelPrices ?? {}).filter(([k]) => FUEL_COMMODITIES.has(k));
  const fuelPrices = { ...sample.fuelPrices, ...Object.fromEntries(known) };
  const fuelPaths: Record<string, CarbonPath> = {};
  for (const [k, end] of Object.entries(overrides.fuelPricesEnd ?? {})) {
    if (!FUEL_COMMODITIES.has(k) || horizonYear === undefined || horizonYear <= baseYear || end === fuelPrices[k]) continue;
    fuelPaths[k] = {
      points: [
        { year: baseYear, price: fuelPrices[k]! },
        { year: horizonYear, price: end },
      ],
    };
  }
  return {
    discountRate: overrides.discountRate ?? sample.discountRate,
    fuelPrices,
    fuelPaths,
    carbonPrice: overrides.carbonPrice ?? sample.carbonPrice,
  };
}

/** What each catalogue source produces (`output`), by key: the LCOE table needs it to skip storage. */
export function sourceOutputs(sources: { key: string; output?: string }[]): Record<string, string | undefined> {
  return Object.fromEntries(sources.map((s) => [s.key, s.output]));
}
