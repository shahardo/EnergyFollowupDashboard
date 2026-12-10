import type { Project, ProjectStatus } from '../../../schema';

/** A colour for each status: the box outline, the progress strip and the KPI pills. */
export const statusColors: Record<ProjectStatus, string> = {
  'on-track': '#2f9e44',
  'at-risk': '#f08c00',
  delayed: '#e03131',
};

/** An energy source (a group of Gantt rows) and its performance metrics for the KPI box at the head of the row. */
export interface GanttSource {
  key: string;
  label: string;
  /** The progress of the tasks planned to end by the reference year (0..100), or null when there are none. */
  progressPct: number | null;
  counts: Record<ProjectStatus, number>;
  /** The new power the supply scenario requires in the source by the reference year. */
  targetGW: number;
}

/** The lane height (pixels). */
export const ROW = 30;
/** Top margin: the time-axis labels above the Gantt, and the control above the KPI column. */
export const TOP = 48;
/** Each source takes at least two lanes, so the KPI box (two rows) fits. */
export const MIN_LANES = 2;
export const DAY = 86_400_000;
export const YEAR = 365 * DAY;
/** Margin at the ends of the time axis. */
export const TIME_PAD = 60 * DAY;

// The renderItem types in ECharts (only what is used).
export type Rect = { x: number; y: number; width: number; height: number };
export type Api = {
  value: (i: number) => number;
  coord: (v: [number, number]) => [number, number];
  size: (v: [number, number]) => [number, number];
};
export type Params = { coordSys: Rect; dataIndex: number };

/** A task's row in the task series: `value` = [row, start, plannedEnd, progressX, projectedEnd (-1: none)] in ms. */
export interface GanttRow {
  id: string;
  value: number[];
  status: ProjectStatus;
  project: Project;
}

/** A source's group of rows: its first and last row index in the chart. */
export interface GanttGroup {
  first: number;
  last: number;
  source: GanttSource;
}

/** What the series builders read: the layout, the theme colours and the sizes of the current render. */
export interface GanttCtx {
  groups: GanttGroup[];
  rows: GanttRow[];
  /** The time axis start (ms): the background and KPI boxes are positioned from it. */
  min: number;
  /** The "as of" date as ms. */
  now: number;
  asOf: string;
  targetYear: number;
  dark: boolean;
  narrow: boolean;
  /** Axis text, box text and grid line colours. */
  text: string;
  boxText: string;
  grid: string;
  gutter: number;
  gap: number;
  targetW: number;
  kpiW: number;
  channelColor: (key: string) => string;
  /** Source key → label (for the task tooltip). */
  sourceLabel: Map<string, string>;
}
