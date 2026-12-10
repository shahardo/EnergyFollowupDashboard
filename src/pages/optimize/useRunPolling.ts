import { useCallback, useEffect, useRef, useState } from 'react';
import { api, isAbortError, type Run } from '../../api/client';
import { describeError } from '../../api/errorText';
import { retryDelay, shouldGiveUp } from './backoff';
import { latestOnly } from './latestOnly';

/** Whether a run is still queued or running. */
export const isActive = (r: Run | null | undefined): boolean => r?.status === 'queued' || r?.status === 'running';

/** Whether two answers for a run say the same (so a poll that changed nothing need not re-render the page). */
export function sameRun(a: Run | null | undefined, b: Run | null | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Run>;
  for (const k of keys) {
    if (k === 'warnings') {
      if ((a.warnings ?? []).join('\n') !== (b.warnings ?? []).join('\n')) return false;
    } else if (a[k] !== b[k]) return false;
  }
  return true;
}

/** What `useRunPolling` tells the page: why polling stopped (null while it works), and how to start it again. */
export interface PollingState {
  stalled: string | null;
  reconnect: () => void;
}

/**
 * Polls the run on display while it is active. One request at a time, each aborted when the run changes or the page
 * unmounts, and a response that is no longer the newest is dropped. After a failed request it waits longer each time
 * (`retryDelay`) and gives up after `BACKOFF_MAX_FAILURES` in a row: `stalled` then holds the reason, and `reconnect`
 * starts polling again. `onUpdate` gets a still-active run, `onFinished` the run that just ended.
 */
export function useRunPolling(
  runId: string | null,
  active: boolean,
  onUpdate: (run: Run) => void,
  onFinished: (run: Run) => void,
  intervalMs: number,
): PollingState {
  // The callbacks are read through a ref, so a new function each render does not restart the polling.
  const callbacks = useRef({ onUpdate, onFinished });
  useEffect(() => {
    callbacks.current = { onUpdate, onFinished };
  });
  const [stalled, setStalled] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const reconnect = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    setStalled(null);
    if (!runId || !active) return;
    const guard = latestOnly();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let live = true;
    const tick = async () => {
      const req = guard.begin();
      try {
        const next = await api.getRun(runId, { signal: req.signal });
        if (!req.isLatest()) return;
        failures = 0;
        if (isActive(next)) callbacks.current.onUpdate(next);
        else {
          callbacks.current.onFinished(next);
          return;
        }
      } catch (e) {
        if (!live || isAbortError(e)) return; // the run changed or the page closed
        failures += 1;
        if (shouldGiveUp(failures)) {
          setStalled(describeError(e));
          return;
        }
      }
      if (live) timer = setTimeout(tick, retryDelay(failures, intervalMs));
    };
    timer = setTimeout(tick, intervalMs);
    return () => {
      live = false;
      clearTimeout(timer);
      guard.cancel();
    };
  }, [runId, active, intervalMs, attempt]);

  return { stalled, reconnect };
}
