import { useMemo } from 'react';
import { he } from '../../i18n/he';
import {
  factorOf,
  fuelCo2,
  fuelGasVolume,
  fuelRatios,
  sourceCo2,
  sourceGasVolume,
  type FuelRatio,
  type SourceFactor,
} from '../../model/fuel';
import type { SupplyPoint } from '../../model/supply';
import { toBCM, toGW, toMt, toMtoe, toPJ, toTWh } from '../../model/units';
import { isPowerUnits, type EnergyUnit, type Units } from '../../store/uiStore';

/** J → the chosen total-energy unit (million toe, PJ or TWh). */
export function energyFactor(eu: EnergyUnit): number {
  return eu === 'pj' ? toPJ(1) : eu === 'twh' ? toTWh(1) : toMtoe(1);
}

/** Tooltip digits for each total-energy unit (PJ values are in the hundreds). */
const ENERGY_DIGITS: Record<EnergyUnit, number> = { mtoe: 1, pj: 0, twh: 1 };

/** The total-energy unit's label and tooltip digits. */
export function energyUnitInfo(eu: EnergyUnit): { unit: string; digits: number } {
  return { unit: he.topBar.energyUnitLabel[eu], digits: ENERGY_DIGITS[eu] };
}

/** The unit label and tooltip digits of each units mode; `toe` (total energy) follows `eu`. */
export function unitInfo(units: Units, eu: EnergyUnit = 'mtoe'): { unit: string; digits?: number } {
  if (units === 'toe') return energyUnitInfo(eu);
  const unit = he.topBar.unitLabel[units];
  return units === 'bcm' || units === 'co2' ? { unit, digits: 1 } : { unit };
}

/** The factor from J (final energy) to the display unit: TWh (electricity mode), else the total-energy unit. */
export const energyDisplayFactor = (units: Units, eu: EnergyUnit = 'mtoe'): number =>
  units === 'twh' ? toTWh(1) : energyFactor(eu);

/** The conversion factor from J of electricity to the display unit (TWh / toe / BCM / Mt CO₂eq) by the year's mix. */
export function ratioOf(units: Units, r: FuelRatio | undefined, eu: EnergyUnit = 'mtoe'): number {
  // Total energy: final energy in both charts, so the supply chart's demand line equals the demand chart's net line.
  if (units === 'toe') return energyFactor(eu);
  if (units === 'bcm') return toBCM(r?.gasVolumePerJ ?? 0);
  if (units === 'co2') return toMt(r?.co2PerJ ?? 0);
  return toTWh(1);
}

/**
 * The conversion factor of each year (ratioOf) by the supply mix: converts demand values (J) to the display unit.
 * Returns a function that is stable as long as the supply, the factors and the units do not change.
 */
export function useUnitFactor(
  units: Units,
  supplyPoints: SupplyPoint[],
  years: number[],
  factor: (key: string) => SourceFactor = factorOf,
  eu: EnergyUnit = 'mtoe',
): (year: number) => number {
  return useMemo(() => {
    const ratios = new Map(fuelRatios(supplyPoints, years, factor).map((r) => [r.year, r]));
    return (year: number) => ratioOf(units, ratios.get(year), eu);
  }, [supplyPoints, years, units, factor, eu]);
}

/** The unit note in the chart footer ('' when none is needed). In the power modes only the supply chart explains. */
export function modeNote(units: Units, side: 'demand' | 'supply'): string {
  const s = he.supply;
  // The demand chart is always in final energy (also in BCM and tCO₂eq modes it is shown in toe).
  if (side === 'demand') return units === 'twh' || isPowerUnits(units) ? '' : s.toeDemandNote;
  const notes: Record<Units, string> = {
    twh: '',
    gw: s.gwModeNote,
    gweff: s.gweffModeNote,
    toe: s.toeModeNote,
    bcm: s.bcmModeNote,
    co2: s.co2ModeNote,
  };
  return notes[units];
}

/**
 * The display value of an electricity supply point in each units mode (GW: installed power, GWeff: firm power).
 * `factor`: the source factors (the scenario's factorsOf), for gas consumption and emissions.
 */
export function supplyValue(
  units: Units,
  factor: (key: string) => SourceFactor = factorOf,
  eu: EnergyUnit = 'mtoe',
): (p: SupplyPoint) => number {
  const ef = energyFactor(eu);
  switch (units) {
    case 'twh':
      return (p) => toTWh(p.energy);
    case 'gw':
      return (p) => toGW(p.power);
    case 'gweff':
      return (p) => toGW(p.firmPower);
    case 'toe':
      return (p) => p.energy * ef;
    case 'bcm':
      return (p) => toBCM(sourceGasVolume(factor(p.source), p.energy));
    case 'co2':
      return (p) => toMt(sourceCo2(factor(p.source), p.energy));
  }
}

/**
 * The display value of a directly used fuel (J of final energy) in each units mode. In the power modes it is 0:
 * fuels don't enter the power vs. peak comparison.
 */
export function fuelValue(units: Units, key: string, energy: number, eu: EnergyUnit = 'mtoe'): number {
  switch (units) {
    case 'twh':
      return toTWh(energy);
    case 'toe':
      return energy * energyFactor(eu);
    case 'bcm':
      return toBCM(fuelGasVolume(key, energy));
    case 'co2':
      return toMt(fuelCo2(key, energy));
    case 'gw':
    case 'gweff':
      return 0;
  }
}
