import { useComputedColorScheme } from '@mantine/core';
import { useElementSize } from '@mantine/hooks';
import { CustomChart } from 'echarts/charts';
import { GridComponent, MarkLineComponent, TooltipComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import ReactEChartsCore from 'echarts-for-react/lib/core';
import { forwardRef, useMemo, useRef, type ReactNode } from 'react';
import { assignLanes, parseDate, projectedEnd, projectStatus } from '../../model/projects';
import type { Project } from '../../schema';
import { BASE_OPTION, themeColors, useChartPng, type ChartHandle } from './echartsCore';
import { buildBackgroundSeries } from './gantt/buildBackgroundSeries';
import { buildKpiSeries } from './gantt/buildKpiSeries';
import { buildTaskSeries } from './gantt/buildTaskSeries';
import { buildTooltip } from './gantt/buildTooltip';
import { MIN_LANES, ROW, TIME_PAD, TOP, YEAR, type GanttCtx, type GanttRow, type GanttSource } from './gantt/ganttTypes';

export type { GanttSource };

echarts.use([CustomChart, GridComponent, TooltipComponent, MarkLineComponent, CanvasRenderer]);

interface Props {
  /** המשימות שעברו את הסינון. */
  tasks: Project[];
  /** מקורות האנרגיה (שורות הגאנט), בסדר של לוח ההיצע. */
  sources: GanttSource[];
  /** שנת הייחוס של תיבות ה-KPI. */
  targetYear: number;
  asOf: string;
  channelColor: (key: string) => string;
  onSelect: (id: string) => void;
  /** פקד שמצויר מעל עמודת תיבות ה-KPI (בחירת שנת הייחוס). */
  corner?: (narrow: boolean) => ReactNode;
}

/**
 * גאנט מקורות אנרגיה: קבוצת שורות לכל מקור, ובה תיבות משימה עם שמן. משימות חופפות עוברות לנתיב נוסף.
 * בראש כל קבוצה (מימין) תיבת KPI ותיבת יעד מסובבת, מצוירות בתוך הקנבס כדי שייכנסו ל-PNG.
 * שלוש סדרות custom: רקע מתחלף לכל מקור, תיבות ה-KPI (id: kpi) ותיבות המשימה (id: tasks) עם קו "נכון ל-".
 */
export const GanttChart = forwardRef<ChartHandle, Props>(function GanttChart(
  { tasks, sources, targetYear, asOf, channelColor, onSelect, corner },
  ref,
) {
  const dark = useComputedColorScheme('light') === 'dark';
  const chartRef = useRef<ReactEChartsCore>(null);
  const { ref: boxRef, width } = useElementSize();
  // במסך צר: שמות קצרים יותר ותוויות קטנות, כדי שלתיבות יישאר מקום.
  const narrow = width > 0 && width < 600;
  // תיבת ה-KPI (מימין) ותיבת היעד המסובבת (משמאלה), מחוץ לשטח הגאנט.
  const kpiW = narrow ? 132 : 230;
  const targetW = narrow ? 20 : 24;
  const gap = narrow ? 4 : 6;
  const gutter = gap + targetW + 4 + kpiW + 2;
  useChartPng(ref, chartRef, dark);
  // הלחיצה קוראת את onSelect העדכני דרך ref, כדי ש-onEvents יישאר יציב: echarts-for-react
  // משמיד ובונה מחדש את הגרף כש-onEvents משתנה.
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const onEvents = useMemo(
    () => ({
      click: (p: { seriesId?: string; data?: { id?: string } }) =>
        p.seriesId === 'tasks' && p.data?.id && onSelectRef.current(p.data.id),
    }),
    [],
  );

  // ── פריסה: נתיב לכל משימה, וטווח השורות של כל מקור ──────────────────────
  const layout = useMemo(() => {
    const lanes = assignLanes(tasks, asOf);
    // מספר הנתיבים של כל מקור, במעבר אחד על המשימות.
    const laneCount = new Map<string, number>();
    for (const t of tasks) laneCount.set(t.channel, Math.max(laneCount.get(t.channel) ?? 0, (lanes.get(t.id) ?? 0) + 1));
    const rowIds: string[] = [];
    const groups: { first: number; last: number; source: GanttSource }[] = [];
    const firstRow = new Map<string, number>();
    for (const s of sources) {
      const n = Math.max(MIN_LANES, laneCount.get(s.key) ?? 0);
      firstRow.set(s.key, rowIds.length);
      groups.push({ first: rowIds.length, last: rowIds.length + n - 1, source: s });
      for (let l = 0; l < n; l++) rowIds.push(`${s.key}#${l}`);
    }
    const visible = tasks.filter((t) => firstRow.has(t.channel));
    return { lanes, rowIds, groups, firstRow, visible };
  }, [tasks, sources, asOf]);

  const option = useMemo(() => {
    const { lanes, rowIds, groups, firstRow, visible } = layout;
    const { text, boxText, grid } = themeColors(dark);
    const now = parseDate(asOf);
    const rows: GanttRow[] = visible.map((p) => {
      const start = parseDate(p.plannedStart);
      const end = parseDate(p.plannedEnd);
      const projected = projectedEnd(p, asOf);
      const row = firstRow.get(p.channel)! + (lanes.get(p.id) ?? 0);
      return {
        id: p.id,
        value: [row, start, end, start + (end - start) * p.progress, projected ?? -1],
        status: projectStatus(p, asOf),
        project: p,
      };
    });
    // ── ציר הזמן ──────────────────────────────────────────────────────────
    const plannedMax = Math.max(now, ...rows.map((r) => r.value[2]));
    // סיום צפוי רחוק מאוד (קצב איטי מאוד) לא מותח את הציר: הפס המקווקו נחתך בקצה.
    const allTimes = rows.flatMap((r) => [r.value[1], Math.min(Math.max(r.value[2], r.value[4]), plannedMax + 2 * YEAR), now]);
    const min = allTimes.length ? Math.min(...allTimes) - TIME_PAD : now - YEAR;
    const max = allTimes.length ? Math.max(...allTimes) + TIME_PAD : now + YEAR;

    const ctx: GanttCtx = {
      groups,
      rows,
      min,
      now,
      asOf,
      targetYear,
      dark,
      narrow,
      text,
      boxText,
      grid,
      gutter,
      gap,
      targetW,
      kpiW,
      channelColor,
      sourceLabel: new Map(sources.map((s) => [s.key, s.label])),
    };
    return {
      ...BASE_OPTION,
      grid: { left: narrow ? 4 : 12, right: gutter, top: TOP, bottom: 8, containLabel: false },
      tooltip: buildTooltip(ctx),
      xAxis: {
        type: 'time',
        min,
        max,
        position: 'top',
        axisLabel: { color: text, hideOverlap: true, fontSize: narrow ? 10 : 12 },
        axisLine: { lineStyle: { color: grid } },
        splitLine: { show: true, lineStyle: { color: grid } },
      },
      yAxis: {
        type: 'category',
        inverse: true,
        position: 'right',
        data: rowIds,
        axisTick: { show: false },
        axisLine: { show: false },
        axisLabel: { show: false },
      },
      // Three series, bottom to top: the alternating background, the KPI boxes (id kpi), the task boxes (id tasks).
      series: [buildBackgroundSeries(ctx), buildKpiSeries(ctx), buildTaskSeries(ctx)],
    };
  }, [layout, sources, targetYear, asOf, dark, channelColor, narrow, gutter, gap, targetW, kpiW]);

  const height = Math.max(160, layout.rowIds.length * ROW + TOP + 22);
  return (
    <div ref={boxRef} style={{ position: 'relative' }}>
      {corner && (
        <div
          style={{
            // מעל עמודת תיבות ה-KPI; הכפתורים בקצה השמאלי שלה, 10px מעל התיבה הראשונה (שמתחילה ב-TOP + 3).
            position: 'absolute',
            top: 0,
            right: 2,
            width: narrow ? gutter - 2 : kpiW,
            height: TOP - 7,
            zIndex: 1,
            display: 'flex',
            alignItems: 'flex-end',
          }}
        >
          {corner(narrow)}
        </div>
      )}
      <ReactEChartsCore
        ref={chartRef}
        echarts={echarts}
        option={option}
        notMerge
        style={{ height, width: '100%' }}
        onEvents={onEvents}
      />
    </div>
  );
});
