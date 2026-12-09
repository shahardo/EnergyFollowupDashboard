import { useEffect, useRef } from 'react';
import { api, type Run } from '../../api/client';
import { latestOnly } from './latestOnly';

/** Whether a run is still queued or running. */
export const isActive = (r: Run | null | undefined): boolean => r?.status === 'queued' || r?.status === 'running';

/**
 * Polls the run on display while it is active. One request at a time (a slow one makes the next tick skip), each
 * aborted when the run changes or the page unmounts, and a response that is no longer the newest is dropped.
 * `onUpdate` gets a still-active run, `onFinished` the run that just ended.
 */
export function useRunPolling(
  runId: string | null,
  active: boolean,
  onUpdate: (run: Run) => void,
  onFinished: (run: Run) => void,
  intervalMs: number,
): void {
  // The callbacks are read through a ref, so a new function each render does not restart the interval.
  const callbacks = useRef({ onUpdate, onFinished });
  useEffect(() => {
    callbacks.current = { onUpdate, onFinished };
  });

  useEffect(() => {
    if (!runId || !active) return;
    const guard = latestOnly();
    let inFlight = false;
    const timer = setInterval(async () => {
      if (inFlight) return;
      inFlight = true;
      const req = guard.begin();
      try {
        const next = await api.getRun(runId, { signal: req.signal });
        if (!req.isLatest()) return;
        if (isActive(next)) callbacks.current.onUpdate(next);
        else callbacks.current.onFinished(next);
      } catch {
        /* an abort (run changed) or a network error: the next tick tries again */
      } finally {
        inFlight = false;
      }
    }, intervalMs);
    return () => {
      clearInterval(timer);
      guard.cancel();
    };
  }, [runId, active, intervalMs]);
}
