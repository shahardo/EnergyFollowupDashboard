import * as echarts from 'echarts/core';
import { he } from '../../../i18n/he';
import { pattern } from '../patterns';
import { statusColors, type Api, type GanttCtx, type Params, type Rect } from './ganttTypes';

/** The task boxes (series `tasks`): planned span, progress strip, projected-end extension, plus the "as of" line. */
export function buildTaskSeries(c: GanttCtx) {
  const { rows, dark, narrow, boxText, text, asOf, now, channelColor } = c;
  return {
    id: 'tasks',
    type: 'custom',
    z: 2,
    encode: { x: [1, 2, 3, 4], y: 0 },
    data: rows,
    renderItem: (params: Params, api: Api) => {
      const row = api.value(0);
      const [x0, yMid] = api.coord([api.value(1), row]);
      const [x1] = api.coord([api.value(2), row]);
      const [xp] = api.coord([api.value(3), row]);
      const projected = api.value(4);
      const h = Math.min(api.size([0, 1])[1] * 0.76, 24);
      const y = yMid - h / 2;
      const { status, project } = rows[params.dataIndex]!;
      const color = statusColors[status];
      const fill = channelColor(project.channel);
      const cs = params.coordSys;
      const clip = (r: Rect) => echarts.graphic.clipRectByRect(r, cs);
      const children: object[] = [];
      if (projected > 0) {
        const [xe] = api.coord([projected, row]);
        const ext = clip({ x: x1, y, width: xe - x1, height: h });
        if (ext && ext.width > 1)
          children.push({
            type: 'rect',
            shape: { ...ext, r: 3 },
            style: { fill: 'transparent', stroke: color, lineWidth: 1, lineDash: [4, 3], opacity: 0.8 },
          });
      }
      const box = clip({ x: x0, y, width: Math.max(2, x1 - x0), height: h });
      if (!box) return { type: 'group', children };
      children.push({
        type: 'rect',
        shape: { ...box, r: 3 },
        style: { fill, opacity: dark ? 0.32 : 0.22 },
      });
      const prog = clip({ x: x0, y: y + h - 5, width: Math.max(0, xp - x0), height: 4 });
      if (prog && prog.width > 0)
        children.push({ type: 'rect', shape: { ...prog, r: 1 }, style: { fill: pattern(color) } });
      children.push({
        type: 'rect',
        shape: { ...box, r: 3 },
        style: { fill: 'transparent', stroke: color, lineWidth: 1.3 },
      });
      if (box.width >= 24)
        children.push({
          type: 'text',
          silent: true,
          style: {
            text: project.name,
            x: box.x + box.width / 2,
            y: yMid - 1,
            align: 'center',
            verticalAlign: 'middle',
            width: box.width - 8,
            overflow: 'truncate',
            ellipsis: '…',
            fill: boxText,
            fontSize: narrow ? 10 : 11,
            fontFamily: 'inherit',
          },
        });
      return { type: 'group', children };
    },
    markLine: {
      symbol: 'none',
      silent: true,
      // Above the axis years row, not on it.
      label: {
        show: !narrow,
        formatter: `${he.tracking.asOf} ${asOf}`,
        color: text,
        position: 'start',
        distance: 24,
      },
      lineStyle: { color: dark ? '#ff8787' : '#c92a2a', type: 'solid', width: 1.5 },
      data: [{ xAxis: now }],
    },
  };
}
