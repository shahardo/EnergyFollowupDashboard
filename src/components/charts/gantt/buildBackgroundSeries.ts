import { themeColors } from '../echartsCore';
import type { GanttCtx, Api, Params } from './ganttTypes';

/** Alternating background per source, so several lanes of one source read as one group (series 0, silent). */
export function buildBackgroundSeries(c: GanttCtx) {
  const { groups, min, grid, gutter, dark } = c;
  const band = themeColors(dark).band;
  return {
    type: 'custom',
    silent: true,
    z: 0,
    encode: { y: 0 },
    data: groups.map((g, i) => [g.first, g.last, i]),
    renderItem: (params: Params, api: Api) => {
      const cs = params.coordSys;
      const half = api.size([0, 1])[1] / 2;
      const [, y0] = api.coord([min, api.value(0)]);
      const [, y1] = api.coord([min, api.value(1)]);
      const top = y0 - half;
      const children: object[] = [
        {
          type: 'line',
          shape: { x1: cs.x, y1: top, x2: cs.x + cs.width + gutter, y2: top },
          style: { stroke: grid, lineWidth: 1 },
        },
      ];
      if (api.value(2) % 2 === 1)
        children.push({
          type: 'rect',
          shape: { x: cs.x, y: top, width: cs.width, height: y1 + half - top },
          style: { fill: band },
        });
      return { type: 'group', children };
    },
  };
}
