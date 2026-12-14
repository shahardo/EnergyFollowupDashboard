import { he } from '../../i18n/he';
import { carrierColors } from '../charts/palette';

/** The demand per carrier, cumulative, in the chart's unit: electricity, electricity + fuels, and everything (+ direct gas). */
export interface DemandLines {
  elec: number[];
  withFuels: number[];
  total: number[];
}

/** One dashed bound line of the supply chart (the shape `StackedAreaChart`'s `bounds` takes). */
export interface DemandBound {
  name: string;
  values: number[];
  color: string;
  tag: string;
}

/**
 * The dashed bound lines of the supply charts (free and limited): the electricity demand and, above it, electricity + fuels.
 * The solid total line is the gas bound (direct gas is the top band), so gas has no line of its own, and a line that
 * coincides with the one below it is left out.
 */
export function demandBounds(lines: DemandLines): DemandBound[] {
  const t = he.scenarioPlan;
  const same = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]!) < 1e-6);
  const out: DemandBound[] = [
    { name: t.electricDemand, values: lines.elec, color: carrierColors.electricity!, tag: t.tags.electric },
  ];
  if (!same(lines.withFuels, lines.elec) && !same(lines.withFuels, lines.total)) {
    out.push({ name: t.electricFuelDemand, values: lines.withFuels, color: carrierColors.fuels!, tag: t.tags.fuels });
  }
  return out;
}
