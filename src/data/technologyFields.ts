import { toGW, toUsdPerMWh, W_PER_KW } from '../model/units';

/** The numeric fields of the technology table (the optimisation tab), each a field of a supply source. */
export type TechField =
  | 'capitalCost'
  | 'fixedCost'
  | 'variableCost'
  | 'operatingLife'
  | 'earliestYear'
  | 'capacityFactor'
  | 'capacityCredit'
  | 'maxPower'
  | 'maxBuildRate';

const MWH = toUsdPerMWh(1);

/** How a field is shown: display = SI × scale; `integer` for years. The table's order is `TECH_FIELD_ORDER`. */
export const TECH_FIELDS: Record<TechField, { scale: number; integer?: boolean; max?: number; step: number; decimals: number }> = {
  earliestYear: { scale: 1, integer: true, step: 1, decimals: 0 },
  capitalCost: { scale: W_PER_KW, step: 50, decimals: 0 },
  fixedCost: { scale: W_PER_KW, step: 1, decimals: 1 },
  variableCost: { scale: MWH, step: 0.5, decimals: 1 },
  operatingLife: { scale: 1, integer: true, step: 1, decimals: 0 },
  capacityFactor: { scale: 100, step: 1, decimals: 0, max: 100 },
  capacityCredit: { scale: 100, step: 5, decimals: 0, max: 100 },
  maxPower: { scale: toGW(1), step: 0.5, decimals: 1 },
  maxBuildRate: { scale: toGW(1), step: 0.1, decimals: 1 },
};

/** The fields in the table's column order. */
export const TECH_FIELD_ORDER: readonly TechField[] = [
  'earliestYear',
  'capitalCost',
  'fixedCost',
  'variableCost',
  'operatingLife',
  'capacityFactor',
  'capacityCredit',
  'maxPower',
  'maxBuildRate',
];

/** The fields a blank cell clears (no start-year limit, no cap, the model's default build rate). */
export const CLEARABLE_TECH_FIELDS: ReadonlySet<TechField> = new Set(['earliestYear', 'maxPower', 'maxBuildRate']);
