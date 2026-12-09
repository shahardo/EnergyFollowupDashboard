/** One request in flight under a `latestOnly` guard. */
export interface LatestRequest {
  /** Aborted when a newer request begins or the guard is cancelled: pass it to `fetch`. */
  signal: AbortSignal;
  /** Whether this is still the newest request; only then may its response be applied. */
  isLatest: () => boolean;
}

/**
 * A guard for "the response of the request I last made wins" (a slow response of an older request must not overwrite
 * a newer one). `begin()` aborts the previous request and starts a new one; `cancel()` (on unmount) invalidates all.
 */
export function latestOnly() {
  let id = 0;
  let ctrl: AbortController | null = null;
  return {
    /** Starts a request; the previous one is aborted and can no longer apply its response. */
    begin(): LatestRequest {
      ctrl?.abort();
      const mine = ++id;
      const own = new AbortController();
      ctrl = own;
      return { signal: own.signal, isLatest: () => mine === id && !own.signal.aborted };
    },
    /** Invalidates and aborts whatever is in flight. */
    cancel(): void {
      id++;
      ctrl?.abort();
      ctrl = null;
    },
  };
}
