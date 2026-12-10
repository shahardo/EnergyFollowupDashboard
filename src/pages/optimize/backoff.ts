/** The wait before the first retry, the longest wait, and the failures in a row after which polling stops. */
export const BACKOFF_START_MS = 1000;
export const BACKOFF_MAX_MS = 10_000;
export const BACKOFF_MAX_FAILURES = 8;

/**
 * How long to wait after `failures` failures in a row (0 = the normal interval): doubles from 1 s up to the maximum,
 * never shorter than the normal interval.
 */
export function retryDelay(failures: number, normalMs = BACKOFF_START_MS): number {
  if (failures <= 0) return normalMs;
  return Math.min(BACKOFF_MAX_MS, Math.max(normalMs, BACKOFF_START_MS * 2 ** (failures - 1)));
}

/** Whether to stop retrying and ask the user to reconnect. */
export const shouldGiveUp = (failures: number): boolean => failures >= BACKOFF_MAX_FAILURES;
