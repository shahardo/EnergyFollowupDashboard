import { useMemo } from 'react';
import { catalog } from '../data/catalog';
import { effectiveLcoeSystem, sourceOutputs } from '../data/lcoeSystem';
import type { SupplyScenario, SystemOverrides } from '../schema';
import { lcoeTable, type LcoeRow, type LcoeSystem } from '../model/lcoe';
import { useDemandStore } from './demandStore';
import { NO_OVERRIDES, useModelStore } from './modelStore';
import { useSupplyStore } from './supplyStore';

const OUTPUTS = sourceOutputs(catalog.sources);

// Module-level memo on the scenario and the overrides, like useSeries: every caller shares one computation. It holds
// ONE entry, so it assumes one caller pair (the active supply scenario and the user's overrides).
let cache: {
  supply: SupplyScenario;
  overrides: SystemOverrides;
  baseYear: number;
  horizonYear: number | undefined;
  value: { system: LcoeSystem; rows: LcoeRow[] };
} | null = null;

/**
 * The LCOE system and table of a supply scenario, from the cache while the scenario and the overrides are unchanged.
 * Exported for tests; the hook below is the caller.
 */
export function lcoeFor(
  supply: SupplyScenario,
  baseYear: number,
  overrides: SystemOverrides = NO_OVERRIDES,
  horizonYear?: number,
): { system: LcoeSystem; rows: LcoeRow[] } {
  if (
    cache?.supply !== supply ||
    cache.baseYear !== baseYear ||
    cache.horizonYear !== horizonYear ||
    cache.overrides !== overrides
  ) {
    const system = effectiveLcoeSystem(overrides, baseYear, horizonYear);
    cache = { supply, overrides, baseYear, horizonYear, value: { system, rows: lcoeTable(supply, system, baseYear, OUTPUTS) } };
  }
  return cache.value;
}

/**
 * The LCOE table of the active supply scenario at the system assumptions (the sample values with the user's overrides
 * from `modelStore`), with its row index by key.
 */
export function useLcoe() {
  const supply = useSupplyStore((s) => s.scenario);
  const baseYear = useDemandStore((s) => s.scenario.baseYear);
  const horizonYear = useDemandStore((s) => s.scenario.horizonYear);
  const overrides = useModelStore((s) => s.overrides);
  const { system, rows } = lcoeFor(supply, baseYear, overrides, horizonYear);
  const byKey = useMemo(() => new Map(rows.map((r) => [r.key, r])), [rows]);
  return { system, rows, byKey, baseYear };
}
