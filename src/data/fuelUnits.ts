import { J_PER_BARREL, J_PER_KG_H2, J_PER_MMBTU, J_PER_TONNE_COAL } from '../model/units';

/** How a fuel's price is shown: display = $/J × factor, in the unit people quote it in (gas: MMBtu, coal: ton, liquid fuels: barrel). */
export const FUEL_UNITS: Record<string, { factor: number; unit: string }> = {
  NaturalGas: { factor: J_PER_MMBTU, unit: '$/MMBtu' },
  LNG: { factor: J_PER_MMBTU, unit: '$/MMBtu' },
  Coal: { factor: J_PER_TONNE_COAL, unit: '$/ton' },
  FuelOil: { factor: J_PER_BARREL, unit: '$/barrel' },
  OilProducts: { factor: J_PER_BARREL, unit: '$/barrel' },
  CleanFuel: { factor: J_PER_BARREL, unit: '$/barrel' },
  Hydrogen: { factor: J_PER_KG_H2, unit: '$/kg' },
};
