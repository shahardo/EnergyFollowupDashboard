import type { Run, RunStatus } from '../../api/client';
import { he } from '../../i18n/he';

const t = he.optimize;

/** Whether a run status is still in progress (queued or running). */
export const isActiveStatus = (status: RunStatus | undefined): boolean => status === 'queued' || status === 'running';

/** Whether a run is still queued or running (false for no run). */
export const isRunActive = (r: { status: RunStatus } | null | undefined): boolean => isActiveStatus(r?.status);

/** The one-line status of a run under its name: queue position, running time, duration, error or cancelled. */
export function statusText(r: Run): string {
  switch (r.status) {
    case 'queued':
      return t.status.queued(r.queuePosition ?? 0);
    case 'running':
      return t.status.running(r.startedAt ? Math.max(0, Math.round((Date.now() - Date.parse(r.startedAt)) / 1000)) : 0);
    case 'done':
      return t.status.done(r.seconds ?? 0);
    case 'failed':
      return t.status.failed(r.error ?? '');
    case 'cancelled':
      return t.status.cancelled;
  }
}

/** A run's date, mode and status word (the history menu and the runs manager). */
export const describeRun = (r: Run): string =>
  `${new Date(r.createdAt).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' })} · ${
    t.modes[r.runMode ?? 'free']?.label ?? ''
  } · ${t.statusWord[r.status]}`;

/** A run's label in the history menu: its name first when it has one. */
export const runLabel = (r: Run): string => (r.name ? `${r.name} · ${describeRun(r)}` : describeRun(r));
