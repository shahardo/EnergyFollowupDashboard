import { z } from 'zod';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { FUEL_COMMODITIES, sampleSystem } from '../data/lcoeSystem';
import { isNoCarbon } from '../model/carbonShape';
import type { CarbonPath } from '../model/lcoe';
import { SystemOverridesSchema, type SystemOverrides } from '../schema';
import { omit } from '../utils/omit';
import { safeJSONStorage } from './safeStorage';

/** Tolerance when a value is compared with the sample (a number typed back to the sample value is no override). */
const EPS = 1e-12;
/** The overrides when there are none (one shared object, so selectors stay stable). */
export const NO_OVERRIDES: SystemOverrides = Object.freeze({}) as SystemOverrides;

/**
 * The model assumptions the user changed (optimisation tab): discount rate, reserve factor, carbon price path, fuel prices, the natural-gas limits (yearly cap, total reserve: no sample value, no limit), the emissions target (none by default) and the carbon-removal price path.
 * It holds only the differences from the sample values in `energySystem.json`, so "reset" is `clear()` and a changed
 * sample still reaches anyone who didn't override it. The overrides go in the run request; they are model settings, not
 * scenario content (never in scenario files).
 */
interface ModelState {
  overrides: SystemOverrides;
  setDiscountRate: (v: number | undefined) => void;
  setReserveMargin: (v: number | undefined) => void;
  /** Sets the carbon price path; a path with no price above 0 is the sample (none) and removes the override. */
  setCarbonPrice: (path: CarbonPath | undefined) => void;
  /** Sets the emissions target: net CO₂ of the horizon year as a fraction of the base year's (0..1); undefined removes it. */
  setEmissionTarget: (v: number | undefined) => void;
  /** Sets the carbon-removal price path ($/kg); a path equal to the sample ($100/t), or undefined, removes the override. */
  setCdrPrice: (path: CarbonPath | undefined) => void;
  /** Sets one fuel's import price in the base year ($/J); the sample value, or undefined, removes it. */
  setFuelPrice: (commodity: string, price: number | undefined) => void;
  /** Sets one fuel's import price in the horizon year ($/J); equal to its base-year price, or undefined, removes it. */
  setFuelPriceEnd: (commodity: string, price: number | undefined) => void;
  /** Sets the yearly cap on natural-gas use (m³ per year); undefined removes the limit. */
  setGasAnnualMax: (v: number | undefined) => void;
  /** Sets the total natural gas available from the base year on (m³); undefined removes the limit. */
  setGasTotalMax: (v: number | undefined) => void;
  /** Replaces every override at once (an imported file); values equal to the sample are dropped. */
  setOverrides: (o: SystemOverrides) => void;
  /** Back to the sample values. */
  clear: () => void;
}

/** The overrides with `key` set, or removed when `value` is undefined. */
function withKey<K extends keyof SystemOverrides>(o: SystemOverrides, key: K, value: SystemOverrides[K] | undefined): SystemOverrides {
  const rest = omit(o, key);
  return value === undefined ? rest : { ...rest, [key]: value };
}

const same = (a: number, b: number) => Math.abs(a - b) <= EPS * Math.max(1, Math.abs(b));

/** Drops what is not an override any more: values equal to the sample, empty fuel table, unknown fuels. */
export function normalizeOverrides(o: SystemOverrides): SystemOverrides {
  let out = o;
  if (out.discountRate !== undefined && same(out.discountRate, sampleSystem.discountRate)) out = withKey(out, 'discountRate', undefined);
  if (out.reserveMargin !== undefined && same(out.reserveMargin, sampleSystem.reserveMargin)) out = withKey(out, 'reserveMargin', undefined);
  if (out.carbonPrice && sampleSystem.emissionPenalty === 0 && isNoCarbon(out.carbonPrice)) out = withKey(out, 'carbonPrice', undefined);
  if (out.cdrPrice && out.cdrPrice.points.every((p) => same(p.price, sampleSystem.cdrPrice))) out = withKey(out, 'cdrPrice', undefined);
  if (out.fuelPrices) {
    const samples = new Map(sampleSystem.fuels.map((f) => [f.commodity, f.price]));
    const kept = Object.entries(out.fuelPrices).filter(([k, v]) => {
      const sample = samples.get(k);
      return FUEL_COMMODITIES.has(k) && (sample === undefined || !same(v, sample));
    });
    out = withKey(out, 'fuelPrices', kept.length ? Object.fromEntries(kept) : undefined);
  }
  if (out.fuelPricesEnd) {
    // An end price equal to the fuel's base-year price (override or sample) is no change over time
    const start = new Map(sampleSystem.fuels.map((f) => [f.commodity, out.fuelPrices?.[f.commodity] ?? f.price]));
    const kept = Object.entries(out.fuelPricesEnd).filter(
      ([k, v]) => FUEL_COMMODITIES.has(k) && !same(v, start.get(k) as number),
    );
    out = withKey(out, 'fuelPricesEnd', kept.length ? Object.fromEntries(kept) : undefined);
  }
  return out;
}

/** The next overrides, or the current object when nothing changed (so a no-op edit doesn't recompute the LCOE table). */
function next(current: SystemOverrides, candidate: SystemOverrides): SystemOverrides {
  const n = normalizeOverrides(candidate);
  if (Object.keys(n).length === 0) return NO_OVERRIDES;
  return JSON.stringify(n) === JSON.stringify(current) ? current : n;
}

const PersistedSchema = z.object({ overrides: SystemOverridesSchema });

/** The model-assumptions store (persisted; invalid saved state falls back to no overrides). */
export const useModelStore = create<ModelState>()(
  persist(
    (set) => ({
      overrides: NO_OVERRIDES,
      setDiscountRate: (v) => set((s) => ({ overrides: next(s.overrides, withKey(s.overrides, 'discountRate', v)) })),
      setReserveMargin: (v) => set((s) => ({ overrides: next(s.overrides, withKey(s.overrides, 'reserveMargin', v)) })),
      setCarbonPrice: (path) => set((s) => ({ overrides: next(s.overrides, withKey(s.overrides, 'carbonPrice', path)) })),
      setEmissionTarget: (v) => set((s) => ({ overrides: next(s.overrides, withKey(s.overrides, 'emissionTarget', v)) })),
      setCdrPrice: (path) => set((s) => ({ overrides: next(s.overrides, withKey(s.overrides, 'cdrPrice', path)) })),
      setFuelPrice: (commodity, price) =>
        set((s) => {
          const prices = { ...(s.overrides.fuelPrices ?? {}) };
          if (price === undefined) delete prices[commodity];
          else prices[commodity] = price;
          return { overrides: next(s.overrides, withKey(s.overrides, 'fuelPrices', prices)) };
        }),
      setFuelPriceEnd: (commodity, price) =>
        set((s) => {
          const prices = { ...(s.overrides.fuelPricesEnd ?? {}) };
          if (price === undefined) delete prices[commodity];
          else prices[commodity] = price;
          return { overrides: next(s.overrides, withKey(s.overrides, 'fuelPricesEnd', prices)) };
        }),
      setGasAnnualMax: (v) => set((s) => ({ overrides: next(s.overrides, withKey(s.overrides, 'gasAnnualMax', v)) })),
      setGasTotalMax: (v) => set((s) => ({ overrides: next(s.overrides, withKey(s.overrides, 'gasTotalMax', v)) })),
      setOverrides: (o) => set((s) => ({ overrides: next(s.overrides, o) })),
      clear: () => set({ overrides: NO_OVERRIDES }),
    }),
    {
      name: 'energy-dashboard/model-assumptions',
      storage: safeJSONStorage,
      version: 1,
      partialize: (s) => ({ overrides: s.overrides }),
      merge: (persisted, current) => {
        const parsed = PersistedSchema.safeParse(persisted);
        return parsed.success ? { ...current, overrides: next(NO_OVERRIDES, parsed.data.overrides) } : current;
      },
    },
  ),
);

/** The overrides to send with a run: undefined when there are none (the request then carries no `system`). */
export const overridesForRun = (o: SystemOverrides): SystemOverrides | undefined => (Object.keys(o).length ? o : undefined);
