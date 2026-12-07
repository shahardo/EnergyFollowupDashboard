import { useMemo } from 'react';
import { catalog } from '../data/catalog';
import { defaultLcoeSystem, sourceOutputs } from '../data/lcoeSystem';
import type { SupplyScenario } from '../schema';
import { lcoeTable, type LcoeRow, type LcoeSystem } from '../model/lcoe';
import { useDemandStore } from './demandStore';
import { useSupplyStore } from './supplyStore';

const OUTPUTS = sourceOutputs(catalog.sources);

// Module-level memo on the scenario object, like useSeries: every caller shares one computation.
let cache: { supply: SupplyScenario; baseYear: number; value: { system: LcoeSystem; rows: LcoeRow[] } } | null = null;

/** The LCOE system and table of a supply scenario, from the cache while the scenario is unchanged. */
export function lcoeFor(supply: SupplyScenario, baseYear: number): { system: LcoeSystem; rows: LcoeRow[] } {
  if (cache?.supply !== supply || cache.baseYear !== baseYear) {
    const system = defaultLcoeSystem(baseYear);
    cache = { supply, baseYear, value: { system, rows: lcoeTable(supply, system, baseYear, OUTPUTS) } };
  }
  return cache.value;
}

/** The LCOE table of the active supply scenario at the system assumptions (sample values), with its row index by key. */
export function useLcoe() {
  const supply = useSupplyStore((s) => s.scenario);
  const baseYear = useDemandStore((s) => s.scenario.baseYear);
  const { system, rows } = lcoeFor(supply, baseYear);
  const byKey = useMemo(() => new Map(rows.map((r) => [r.key, r])), [rows]);
  return { system, rows, byKey, baseYear };
}
