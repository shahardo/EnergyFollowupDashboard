/**
 * יחידות: כל הנתונים והחישובים ביחידות SI בסיסיות (J, W, kg, m³, $, שברים). ההמרה ליחידות התצוגה
 * (TWh, GW, Mtoe, BCM, Mt, %) נעשית רק בתצוגה, בייצוא CSV ובמדדים. אותם קבועים ב-backend/energy_model/units.py.
 *
 * השנה היא צעד הזמן של המודל: קצבים שנתיים נשארים "לשנה" (צמיחה, עלות קבועה), ואורך חיים בשנים.
 */

/** שניות בשנה (365 ימים, 8760 שעות). */
export const SECONDS_PER_YEAR = 8760 * 3600;
/** J ב-TWh. */
export const J_PER_TWH = 3.6e15;
/** J ב-PJ. */
export const J_PER_PJ = 1e15;
/** W ב-GW. */
export const W_PER_GW = 1e9;
/** W ב-MW. */
export const W_PER_MW = 1e6;
/** J בטון שווה ערך נפט (toe, הגדרת IEA). */
export const J_PER_TOE = 41.868e9;
/** kg במיליון טון. */
export const KG_PER_MT = 1e9;
/** m³ במיליארד מ"ק (BCM). */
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
/** J in a MMBtu (gas prices are quoted per MMBtu), in a GJ, and in a kg of hydrogen (120 MJ/kg, lower heating value). */
export const J_PER_MMBTU = 1.055056e9;
export const J_PER_GJ = 1e9;
export const J_PER_KG_H2 = 1.2e8;
/** Energy in a barrel of liquid fuel (crude / fuel oil / diesel are all ~5.8–6.3 GJ; one sample value, 6.1 GJ). */
export const J_PER_BARREL = 6.1e9;
/** Energy in a tonne of steam coal (~25 GJ, 6000 kcal/kg; a sample value). */
export const J_PER_TONNE_COAL = 25e9;
/** kg in a tonne. */
export const KG_PER_TONNE = 1e3;
/** תוכן האנרגיה של מ"ק גז טבעי (J; 10.3 TWh תרמי ל-BCM). */
export const J_PER_M3_GAS = (10.3 * J_PER_TWH) / M3_PER_BCM;

/** E[J] של הספק p[W] במקדם ניצול cf לאורך שנה. */
export const energyOf = (power: number, cf: number): number => power * cf * SECONDS_PER_YEAR;
/** P[W] הממוצע של אנרגיה שנתית e[J] במקדם עומס lf (השיא: e / (שנה × lf)). */
export const powerOf = (energy: number, lf: number): number => energy / (SECONDS_PER_YEAR * lf);

// ── המרות לתצוגה ─────────────────────────────────────────────────────────
/** J → TWh. */
export const toTWh = (j: number): number => j / J_PER_TWH;
/** TWh → J. */
export const fromTWh = (twh: number): number => twh * J_PER_TWH;
/** W → GW. */
export const toGW = (w: number): number => w / W_PER_GW;
/** GW → W. */
export const fromGW = (gw: number): number => gw * W_PER_GW;
/** W → MW. */
export const toMW = (w: number): number => w / W_PER_MW;
/** MW → W. */
export const fromMW = (mw: number): number => mw * W_PER_MW;
/** J → מיליון טון שווה ערך נפט (Mtoe, מיליון שעט"ן). */
export const toMtoe = (j: number): number => j / J_PER_TOE / 1e6;
/** J → PJ. */
export const toPJ = (j: number): number => j / J_PER_PJ;
/** m³ → BCM. */
export const toBCM = (m3: number): number => m3 / M3_PER_BCM;
/** kg → מיליון טון (Mt). */
export const toMt = (kg: number): number => kg / KG_PER_MT;
/** Area: m² → km². */
export const toKm2 = (m2: number): number => m2 / M2_PER_KM2;
/** Land footprint: m² per W → dunam per MW (1e6 W/MW ÷ 1000 m²/dunam). */
export const toDunamPerMW = (m2PerW: number): number => (m2PerW * W_PER_MW) / M2_PER_DUNAM;
/** Land footprint: dunam per MW → m² per W. */
export const fromDunamPerMW = (dunamPerMW: number): number => (dunamPerMW * M2_PER_DUNAM) / W_PER_MW;
/** שבר → אחוזים. */
export const toPct = (f: number): number => f * 100;
/** אחוזים → שבר. */
export const fromPct = (pct: number): number => pct / 100;
/** Carbon price: $ per kg CO₂eq → $ per tonne. */
export const toUsdPerTonne = (perKg: number): number => perKg * KG_PER_TONNE;
/** Carbon price: $ per tonne → $ per kg CO₂eq. */
export const fromUsdPerTonne = (perTonne: number): number => perTonne / KG_PER_TONNE;
/** Cost per J → $ per MWh. */
export const toUsdPerMWh = (perJ: number): number => perJ * J_PER_MWH;
