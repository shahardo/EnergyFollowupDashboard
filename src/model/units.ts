/**
 * Units: all the data and calculations are in base SI units (J, W, kg, m³, $, fractions). Conversion to display units
 * (TWh, GW, Mtoe, BCM, Mt, %) is done only for display, CSV export and the metrics. The same constants are in backend/energy_model/units.py.
 *
 * The year is the model's time step: annual rates stay "per year" (growth, fixed cost), and a lifetime is in years.
 */

/** Seconds in a year (365 days, 8760 hours). */
export const SECONDS_PER_YEAR = 8760 * 3600;
/** J in a TWh. */
export const J_PER_TWH = 3.6e15;
/** J in a PJ. */
export const J_PER_PJ = 1e15;
/** W in a GW. */
export const W_PER_GW = 1e9;
/** W in a MW. */
export const W_PER_MW = 1e6;
/** J in a tonne of oil equivalent (toe, the IEA definition). */
export const J_PER_TOE = 41.868e9;
/** kg in a million tonnes. */
export const KG_PER_MT = 1e9;
/** m³ in a billion m³ (BCM). */
export const M3_PER_BCM = 1e9;
/** m² in a dunam (1000) and in a km² (1e6). */
export const M2_PER_DUNAM = 1e3;
export const M2_PER_KM2 = 1e6;
/** J in a MWh (3.6e9): converts a cost per J to a cost per MWh. */
export const J_PER_MWH = 3.6e9;
/** W in a kW: converts a cost per W to a cost per kW. */
export const W_PER_KW = 1e3;
/** Converts kg CO₂eq per J to g per kWh (× 1000 g/kg × 3.6e6 J/kWh): an emission factor in the units people quote. */
export const G_PER_KWH = 3.6e9;
/** J in a MMBtu (gas prices are quoted per MMBtu) and in a kg of hydrogen (120 MJ/kg, lower heating value). */
export const J_PER_MMBTU = 1.055056e9;
export const J_PER_KG_H2 = 1.2e8;
/** Energy in a barrel of liquid fuel (crude / fuel oil / diesel are all ~5.8–6.3 GJ; one sample value, 6.1 GJ). */
export const J_PER_BARREL = 6.1e9;
/** Energy in a tonne of steam coal (~25 GJ, 6000 kcal/kg; a sample value). */
export const J_PER_TONNE_COAL = 25e9;
/** kg in a tonne. */
export const KG_PER_TONNE = 1e3;
/** The energy content of a m³ of natural gas (J; 10.3 TWh thermal per BCM). */
export const J_PER_M3_GAS = (10.3 * J_PER_TWH) / M3_PER_BCM;

/** E[J] of power p[W] at utilisation factor cf over a year. */
export const energyOf = (power: number, cf: number): number => power * cf * SECONDS_PER_YEAR;

// ── Display conversions ──────────────────────────────────────────────────
/** J → TWh. */
export const toTWh = (j: number): number => j / J_PER_TWH;
/** TWh → J. */
export const fromTWh = (twh: number): number => twh * J_PER_TWH;
/** W → GW. */
export const toGW = (w: number): number => w / W_PER_GW;
/** GW → W. */
export const fromGW = (gw: number): number => gw * W_PER_GW;
/** MW → W. */
export const fromMW = (mw: number): number => mw * W_PER_MW;
/** J → million tonnes of oil equivalent (Mtoe). */
export const toMtoe = (j: number): number => j / J_PER_TOE / 1e6;
/** J → PJ. */
export const toPJ = (j: number): number => j / J_PER_PJ;
/** m³ → BCM. */
export const toBCM = (m3: number): number => m3 / M3_PER_BCM;
/** BCM → m³. */
export const fromBCM = (bcm: number): number => bcm * M3_PER_BCM;
/** kg → million tonnes (Mt). */
export const toMt = (kg: number): number => kg / KG_PER_MT;
/** Area: m² → km². */
export const toKm2 = (m2: number): number => m2 / M2_PER_KM2;
/** Land footprint: m² per W → dunam per MW (1e6 W/MW ÷ 1000 m²/dunam). */
export const toDunamPerMW = (m2PerW: number): number => (m2PerW * W_PER_MW) / M2_PER_DUNAM;
/** Land footprint: dunam per MW → m² per W. */
export const fromDunamPerMW = (dunamPerMW: number): number => (dunamPerMW * M2_PER_DUNAM) / W_PER_MW;
/** A fraction → percent. */
export const toPct = (f: number): number => f * 100;
/** Percent → a fraction. */
export const fromPct = (pct: number): number => pct / 100;
/** Carbon price: $ per kg CO₂eq → $ per tonne. */
export const toUsdPerTonne = (perKg: number): number => perKg * KG_PER_TONNE;
/** Carbon price: $ per tonne → $ per kg CO₂eq. */
export const fromUsdPerTonne = (perTonne: number): number => perTonne / KG_PER_TONNE;
/** Cost per J → $ per MWh. */
export const toUsdPerMWh = (perJ: number): number => perJ * J_PER_MWH;
