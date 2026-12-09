import type { Project, ProjectStatus } from '../../../schema';

/** צבע לכל סטטוס: מסגרת התיבה, פס ההתקדמות וגלולות ה-KPI. */
export const statusColors: Record<ProjectStatus, string> = {
  'on-track': '#2f9e44',
  'at-risk': '#f08c00',
  delayed: '#e03131',
};

/** מקור אנרגיה (קבוצת שורות בגאנט) ומדדי הביצוע שלו לתיבת ה-KPI שבראש השורה. */
export interface GanttSource {
  key: string;
  label: string;
  /** התקדמות המשימות שמתוכננות להסתיים עד שנת הייחוס (0..100), או null כשאין. */
  progressPct: number | null;
  counts: Record<ProjectStatus, number>;
  /** ההספק החדש שתרחיש ההיצע דורש במקור עד שנת הייחוס. */
  targetGW: number;
}

/** גובה נתיב (פיקסלים). */
export const ROW = 30;
/** מרווח עליון: תוויות ציר הזמן מעל הגאנט, והפקד שמעל עמודת ה-KPI. */
export const TOP = 48;
/** כל מקור תופס לפחות שני נתיבים, כדי שתיבת ה-KPI (שתי שורות) תיכנס. */
export const MIN_LANES = 2;
export const DAY = 86_400_000;
export const YEAR = 365 * DAY;
/** מרווח בקצוות ציר הזמן. */
export const TIME_PAD = 60 * DAY;

// הטיפוסים של renderItem ב-ECharts (רק מה שבשימוש).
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
