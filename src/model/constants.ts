/** Constants shared by more than one model module (their Python twins are in `backend/energy_model/constants.py`). */
import { W_PER_GW } from './units';

/**
 * A capacity credit from which a source counts as firm. The peak gap is covered first by sources with a credit of at
 * least this (storage, gas, imports): a low-credit source (solar, 0.05) would need 20 times the power to cover the same
 * GW of peak, so it is used for the peak only when no firm source is free.
 */
export const FIRM_CREDIT_MIN = 0.5;

/** A change smaller than this (W) is not reported as an addition or a removal: 0.005 GW. */
export const REPORT_EPS = 0.005 * W_PER_GW;
