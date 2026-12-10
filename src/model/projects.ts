import { isRealIsoDate, ProjectStatusSchema, type Project, type ProjectStatus, type SupplyScenario } from '../schema';
import { linearShare } from './math';
import { sourceCapacity } from './supply';

const DAY = 86_400_000;

/** 'YYYY-MM-DD' → UTC milliseconds; NaN for a string that is not a real calendar day (never a silent rollover). */
export const parseDate = (iso: string) =>
  isRealIsoDate(iso) ? Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) : NaN;
/** UTC milliseconds → 'YYYY-MM-DD'. */
export const formatDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** All the statuses, in display order (legend, filter, editor). */
export const PROJECT_STATUSES: readonly ProjectStatus[] = ProjectStatusSchema.options;

/** The gap (a fraction) between actual and expected progress up to which the project is "on track". */
export const ON_TRACK_TOLERANCE = 0.1;
/** The gap up to which the project is "at risk". Beyond it: "delayed". */
export const AT_RISK_TOLERANCE = 0.25;

/** The expected progress (0..1) by the time elapsed since the project started. */
export function expectedProgress(p: Project, asOf: string): number {
  const start = parseDate(p.plannedStart);
  const end = parseDate(p.plannedEnd);
  return linearShare(parseDate(asOf), start, end);
}

/** The status by progress against expected (ON_TRACK_TOLERANCE / AT_RISK_TOLERANCE). A completed task is always on track. */
export function computedStatus(p: Project, asOf: string): ProjectStatus {
  if (p.progress >= 1) return 'on-track';
  const delta = p.progress - expectedProgress(p, asOf);
  if (delta >= -ON_TRACK_TOLERANCE) return 'on-track';
  if (delta >= -AT_RISK_TOLERANCE) return 'at-risk';
  return 'delayed';
}

/** An explicit status overrides the calculation. */
export function projectStatus(p: Project, asOf: string): ProjectStatus {
  return p.status ?? computedStatus(p, asOf);
}

/**
 * The expected end date, in milliseconds.
 * If the project is behind, the work pace is continued up to now: start + elapsed / progress.
 * Never before the planned end. With no progress after the start has passed, it cannot be estimated: null.
 */
export function projectedEnd(p: Project, asOf: string): number | null {
  const start = parseDate(p.plannedStart);
  const end = parseDate(p.plannedEnd);
  const now = parseDate(asOf);
  if (p.progress >= 1) return Math.min(end, now);
  if (now <= start) return end;
  if (p.progress <= 0) return now > start + 30 * DAY ? null : end;
  const extrapolated = start + (now - start) / p.progress;
  return Math.max(end, extrapolated);
}

/**
 * Divides each channel's tasks into lanes, so that tasks that overlap in time are not shown in the same row.
 * Each task goes into the first lane whose last task ended by its start (touching is not overlapping).
 * The end is taken from the expected end when it is later than planned, so the dashed bar does not collide with the next task.
 */
export function assignLanes(tasks: Project[], asOf: string): Map<string, number> {
  const out = new Map<string, number>();
  const byChannel = new Map<string, Project[]>();
  for (const t of tasks) {
    const list = byChannel.get(t.channel);
    if (list) list.push(t);
    else byChannel.set(t.channel, [t]);
  }
  for (const list of byChannel.values()) {
    const sorted = list.sort(
      (a, b) => a.plannedStart.localeCompare(b.plannedStart) || a.plannedEnd.localeCompare(b.plannedEnd),
    );
    const laneEnds: number[] = [];
    for (const t of sorted) {
      const start = parseDate(t.plannedStart);
      const end = Math.max(parseDate(t.plannedEnd), projectedEnd(t, asOf) ?? 0);
      let lane = laneEnds.findIndex((e) => e <= start);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = end;
      out.set(t.id, lane);
    }
  }
  return out;
}

/** The channel's progress (a fraction): the average progress of its tasks, weighted by each task's duration. null when there are no tasks. */
export function channelProgress(tasks: Project[], channel: string): number | null {
  let w = 0;
  let sum = 0;
  for (const t of tasks) {
    if (t.channel !== channel) continue;
    const d = Math.max(DAY, parseDate(t.plannedEnd) - parseDate(t.plannedStart));
    w += d;
    sum += d * t.progress;
  }
  return w > 0 ? sum / w : null;
}

/** The tasks planned to end by the end of the reference year (inclusive). */
export function tasksDueBy(tasks: Project[], year: number): Project[] {
  const last = `${year}-12-31`;
  return tasks.filter((t) => t.plannedEnd <= last);
}

/** The new power (W) the supply scenario requires in each channel: the power in the target year minus the power in the base year. */
export function channelTargets(supply: SupplyScenario, baseYear: number, targetYear: number): Record<string, number> {
  const out: Record<string, number> = {};
  // A source that is disabled, or retired by the target year, needs no new power.
  for (const s of supply.sources) {
    out[s.key] = Math.max(0, sourceCapacity(s, targetYear) - sourceCapacity(s, baseYear));
  }
  return out;
}
