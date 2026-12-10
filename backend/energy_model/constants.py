"""Constants shared by more than one engine module (twin of src/model/constants.ts)."""

from .units import W_PER_GW

#: A capacity credit from which a source counts as firm: the peak gap is covered first by such sources.
FIRM_CREDIT_MIN = 0.5

#: A change smaller than this (W) is not reported as an addition or a removal: 0.005 GW.
REPORT_EPS = 0.005 * W_PER_GW
