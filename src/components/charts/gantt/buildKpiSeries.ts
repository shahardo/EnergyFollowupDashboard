import { PROJECT_STATUSES } from '../../../model/projects';
import { he } from '../../../i18n/he';
import { fmt, ltr } from '../../../utils/format';
import { NEUTRAL_GRAY } from '../palette';
import { textWidth, themeColors } from '../echartsCore';
import { iconDataUrl } from './iconImage';
import { statusColors, type Api, type GanttCtx, type Params } from './ganttTypes';

/** The side (px) of a source's icon tile in its KPI box. */
const ICON_SIZE = 18;

/** The KPI box of each source (name, status pills, % and bar) with the rotated new-GW target box (series `kpi`). */
export function buildKpiSeries(c: GanttCtx) {
  const { groups, min, gap, targetW, kpiW, narrow, dark, grid, boxText, channelColor } = c;
  return {
    // A KPI box for each source, on the right in place of the source name, and to its left the rotated power target box.
    id: 'kpi',
    type: 'custom',
    z: 3,
    clip: false,
    encode: { y: 0 },
    data: groups.map((g, i) => [g.first, g.last, i]),
    renderItem: (params: Params, api: Api) => {
      const cs = params.coordSys;
      const s = groups[params.dataIndex]!.source;
      const half = api.size([0, 1])[1] / 2;
      const [, y0] = api.coord([min, api.value(0)]);
      const [, y1] = api.coord([min, api.value(1)]);
      const top = y0 - half + 3;
      const h = y1 + half - 3 - top;
      const tx = cs.x + cs.width + gap;
      const bx = tx + targetW + 4;
      const right = bx + kpiW;
      const pad = narrow ? 6 : 8;
      const boxFill = themeColors(dark).bg;
      const worst = s.counts.delayed > 0 ? 'delayed' : s.counts['at-risk'] > 0 ? 'at-risk' : 'on-track';
      const tone = s.progressPct === null ? NEUTRAL_GRAY : statusColors[worst];
      const children: object[] = [
        { type: 'rect', shape: { x: bx, y: top, width: kpiW, height: h, r: 6 }, style: { fill: boxFill, stroke: grid, lineWidth: 1 } },
        { type: 'rect', shape: { x: tx, y: top, width: targetW, height: h, r: 6 }, style: { fill: boxFill, stroke: grid, lineWidth: 1 } },
      ];
      // Row 1 (adjacent to the top of the box): the source's icon tile and name (on the right), status pills (on the left).
      const l1 = top + pad + 8;
      const icon = iconDataUrl(s.key, channelColor(s.key), boxFill, dark, ICON_SIZE);
      const sq = icon ? ICON_SIZE : 10;
      children.push(
        icon
          ? {
              type: 'image',
              silent: true,
              style: { image: icon, x: right - pad - sq, y: l1 - sq / 2, width: sq, height: sq },
            }
          : {
              type: 'rect',
              silent: true,
              shape: { x: right - pad - sq, y: l1 - sq / 2, width: sq, height: sq, r: 2 },
              style: { fill: channelColor(s.key) },
            },
      );
      const pillFs = narrow ? 9 : 10;
      const pillH = narrow ? 14 : 16;
      let px = bx + pad;
      for (const st of PROJECT_STATUSES) {
        const n = s.counts[st];
        if (n <= 0) continue;
        const label = narrow ? String(n) : `${he.tracking.statuses[st]} ${n}`;
        const w = textWidth(label, pillFs, 700) + (narrow ? 8 : 12);
        children.push(
          {
            type: 'rect',
            silent: true,
            shape: { x: px, y: l1 - pillH / 2, width: w, height: pillH, r: pillH / 2 },
            style: { fill: `${statusColors[st]}${dark ? '40' : '24'}` },
          },
          {
            type: 'text',
            silent: true,
            style: {
              text: label,
              x: px + w / 2,
              y: l1,
              align: 'center',
              verticalAlign: 'middle',
              fill: statusColors[st],
              fontSize: pillFs,
              fontWeight: 700,
              fontFamily: 'inherit',
            },
          },
        );
        px += w + 3;
      }
      const nameRight = right - pad - sq - 5;
      children.push({
        type: 'text',
        silent: true,
        style: {
          text: s.label,
          x: nameRight,
          y: l1,
          align: 'right',
          verticalAlign: 'middle',
          width: Math.max(10, nameRight - px - 4),
          overflow: 'truncate',
          ellipsis: '…',
          fill: boxText,
          fontSize: narrow ? 12 : 14,
          fontWeight: 600,
          fontFamily: 'inherit',
        },
      });
      // Row 2: the completion percentage (on the right) and the bar on the same row.
      const l2 = l1 + 24;
      const pct = s.progressPct === null ? '–' : `${Math.round(s.progressPct)}%`;
      const pctFs = narrow ? 12 : 14;
      const pctW = Math.max(textWidth('100%', pctFs, 700), textWidth(pct, pctFs, 700));
      children.push({
        type: 'text',
        silent: true,
        style: {
          text: pct,
          x: right - pad,
          y: l2,
          align: 'right',
          verticalAlign: 'middle',
          fill: tone,
          fontSize: pctFs,
          fontWeight: 700,
          fontFamily: 'inherit',
        },
      });
      const barR = right - pad - pctW - 6;
      const barW = Math.max(0, barR - (bx + pad));
      const fillW = (barW * (s.progressPct ?? 0)) / 100;
      children.push(
        {
          type: 'rect',
          silent: true,
          shape: { x: bx + pad, y: l2 - 3, width: barW, height: 6, r: 3 },
          style: { fill: themeColors(dark).track },
        },
        {
          type: 'rect',
          silent: true,
          shape: { x: barR - fillW, y: l2 - 3, width: fillW, height: 6, r: 3 },
          style: { fill: tone },
        },
      );
      // The target box: the new power up to the reference year, rotated 90 degrees.
      children.push({
        type: 'text',
        silent: true,
        x: tx + targetW / 2,
        y: top + h / 2,
        rotation: Math.PI / 2,
        style: {
          text: s.targetGW > 0 ? ltr(`+${fmt(s.targetGW)} GW`) : '–',
          x: 0,
          y: 0,
          align: 'center',
          verticalAlign: 'middle',
          width: h - 6,
          overflow: 'truncate',
          ellipsis: '…',
          fill: s.targetGW > 0 ? boxText : NEUTRAL_GRAY,
          fontSize: narrow ? 10 : 11,
          fontWeight: 600,
          fontFamily: 'inherit',
        },
      });
      return { type: 'group', children };
    },
  };
}
