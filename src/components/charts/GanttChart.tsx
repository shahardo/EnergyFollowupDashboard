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
  /** The tasks that passed the filter. */
  tasks: Project[];
  /** The energy sources (the Gantt rows), in the supply board's order. */
  sources: GanttSource[];
  /** The reference year of the KPI boxes. */
  targetYear: number;
  asOf: string;
  channelColor: (key: string) => string;
  onSelect: (id: string) => void;
  /** A control drawn above the KPI boxes column (choosing the reference year). */
  corner?: (narrow: boolean) => ReactNode;
}

/**
 * An energy-sources Gantt: a group of rows for each source, with task boxes carrying their names. Overlapping tasks move to another lane.
 * At the head of each group (on the right) a KPI box and a rotated target box, drawn inside the canvas so they get into the PNG.
 * Three custom series: an alternating background for each source, the KPI boxes (id: kpi) and the task boxes (id: tasks) with an "as of" line.
 */
export const GanttChart = forwardRef<ChartHandle, Props>(function GanttChart(
  { tasks, sources, targetYear, asOf, channelColor, onSelect, corner },
  ref,
) {
  const dark = useComputedColorScheme('light') === 'dark';
  const chartRef = useRef<ReactEChartsCore>(null);
  const { ref: boxRef, width } = useElementSize();
  // On a narrow screen: shorter names and smaller labels, so the boxes keep room.
  const narrow = width > 0 && width < 600;
  // The KPI box (on the right) and the rotated target box (to its left), outside the Gantt area.
  const kpiW = narrow ? 132 : 230;
  const targetW = narrow ? 20 : 24;
  const gap = narrow ? 4 : 6;
  const gutter = gap + targetW + 4 + kpiW + 2;
  useChartPng(ref, chartRef, dark);
  // The click reads the current onSelect through a ref, so that onEvents stays stable: echarts-for-react
  // destroys and rebuilds the chart when onEvents changes.
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const onEvents = useMemo(
    () => ({
      click: (p: { seriesId?: string; data?: { id?: string } }) =>
        p.seriesId === 'tasks' && p.data?.id && onSelectRef.current(p.data.id),
    }),
    [],
  );

  // ── Layout: a lane for each task, and the row range of each source ──────
  const layout = useMemo(() => {
    const lanes = assignLanes(tasks, asOf);
    // The number of lanes of each source, in one pass over the tasks.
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
    // ── The time axis ──────────────────────────────────────────────────────
    const plannedMax = Math.max(now, ...rows.map((r) => r.value[2]!));
    // A very distant expected end (a very slow pace) does not stretch the axis: the dashed bar is cut at the edge.
    const allTimes = rows.flatMap((r) => [r.value[1]!, Math.min(Math.max(r.value[2]!, r.value[4]!), plannedMax + 2 * YEAR), now]);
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
            // Above the KPI boxes column; the buttons at its left edge, 10px above the first box (which starts at TOP + 3).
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
