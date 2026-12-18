import { ECONOMICS_LIMITS, type SupplySource } from '../schema';

const COST_FIELDS = ['capitalCost', 'fixedCost', 'variableCost'] as const;

/**
 * Makes an edit of a supply source safe to store: an operating life below 1 year (or not a whole number) and an
 * efficiency of 0 or less would make the saved scenario fail its schema on the next load, so they are clamped to the
 * limits, a negative cost becomes 0, a capital-cost trend and floor are held to their ranges, and a value that is not a finite number is dropped (the field is left unchanged).
 */
export function sanitizeSourcePatch(patch: Partial<SupplySource>): Partial<SupplySource> {
  const out: Partial<SupplySource> = { ...patch };
  const bad = (v: unknown) => v !== undefined && !(typeof v === 'number' && Number.isFinite(v));
  if (bad(out.operatingLife)) delete out.operatingLife;
  else if (out.operatingLife !== undefined) {
    out.operatingLife = Math.max(ECONOMICS_LIMITS.operatingLife.min, Math.round(out.operatingLife));
  }
  if (bad(out.efficiency)) delete out.efficiency;
  else if (out.efficiency !== undefined && out.efficiency <= 0) out.efficiency = ECONOMICS_LIMITS.efficiency.min;
  const { min, max } = ECONOMICS_LIMITS.capexTrend;
  if (bad(out.capexTrend)) delete out.capexTrend;
  else if (out.capexTrend !== undefined) out.capexTrend = Math.min(max, Math.max(min, out.capexTrend));
  if (bad(out.capexFloor)) delete out.capexFloor;
  else if (out.capexFloor !== undefined) out.capexFloor = Math.min(1, Math.max(0, out.capexFloor));
  for (const f of COST_FIELDS) {
    if (bad(out[f])) delete out[f];
    else if (out[f] !== undefined && out[f]! < 0) out[f] = 0;
  }
  return out;
}
