"""יחידות: כל הנתונים והחישובים ב-SI בסיסי (J, W, kg, m³, $, שברים), כמו src/model/units.ts.

ההמרה ליחידות תצוגה (TWh, GW, Mtoe, BCM, Mt, %) נעשית רק בתצוגה. השנה היא צעד הזמן של המודל.
"""

from __future__ import annotations

#: Seconds in a year (365 days, 8760 hours).
SECONDS_PER_YEAR = 8760 * 3600
#: J in a TWh.
J_PER_TWH = 3.6e15
#: J in a PJ.
J_PER_PJ = 1e15
#: W in a GW.
W_PER_GW = 1e9
#: W in a MW.
W_PER_MW = 1e6
#: J in a tonne of oil equivalent.
J_PER_TOE = 41.868e9
#: kg in a million tonnes.
KG_PER_MT = 1e9
#: m³ in a BCM.
M3_PER_BCM = 1e9
#: J in a MWh: converts a cost per J to a cost per MWh.
J_PER_MWH = 3.6e9
#: kg in a tonne.
KG_PER_TONNE = 1e3
#: Energy content of a m³ of natural gas (J).
J_PER_M3_GAS = (10.3 * J_PER_TWH) / M3_PER_BCM


def energy_of(power: float, cf: float) -> float:
    """E[J] של הספק [W] במקדם ניצול cf לאורך שנה."""
    return power * cf * SECONDS_PER_YEAR


def from_twh(twh: float) -> float:
    """TWh → J."""
    return twh * J_PER_TWH


def to_twh(j: float) -> float:
    """J → TWh."""
    return j / J_PER_TWH


def from_gw(gw: float) -> float:
    """GW → W."""
    return gw * W_PER_GW


def from_pct(pct: float) -> float:
    """אחוזים → שבר."""
    return pct / 100
