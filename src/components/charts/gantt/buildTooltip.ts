import { he } from '../../../i18n/he';
import { PROJECT_STATUSES, expectedProgress, formatDate } from '../../../model/projects';
import { toPct } from '../../../model/units';
import { escapeHtml, fmt } from '../../../utils/format';
import { tooltipStyle } from '../echartsCore';
import { statusColors, type GanttCtx, type GanttRow } from './ganttTypes';

/**
 * The tooltip of the KPI box and of a task box. Names of tasks, owners and sources come from files, so they go through
 * `escapeHtml` before they enter the tooltip's HTML.
 */
export function buildTooltip(c: GanttCtx) {
  const { groups, sourceLabel, targetYear, asOf } = c;
  return {
    ...tooltipStyle(c.dark),
    trigger: 'item' as const,
    confine: true,
    formatter: (params: { seriesId: string; dataIndex: number; data: GanttRow }) => {
      const t = he.tracking;
      if (params.seriesId === 'kpi') {
        const s = groups[params.dataIndex]!.source;
        const n = s.counts['on-track'] + s.counts['at-risk'] + s.counts.delayed;
        return [
          `<b>${escapeHtml(s.label)}</b>`,
          n > 0 ? t.tasksCount(n) : t.noTasks,
          ...PROJECT_STATUSES.filter((st) => s.counts[st] > 0).map(
            (st) => `<span style="color:${statusColors[st]}">● ${t.statuses[st]} ${s.counts[st]}</span>`,
          ),
          `${t.taskProgress}: ${s.progressPct === null ? '–' : `${Math.round(s.progressPct)}%`}`,
          s.targetGW > 0 ? t.targetLine(fmt(s.targetGW), targetYear) : t.noTarget,
        ].join('<br/>');
      }
      if (params.seriesId !== 'tasks') return '';
      const { project: p, status, value } = params.data;
      const exp = expectedProgress(p, asOf);
      const proj = value[4]! > 0 ? formatDate(value[4]!) : t.cannotEstimate;
      const src = escapeHtml(sourceLabel.get(p.channel) ?? p.channel);
      return [
        `<b>${escapeHtml(p.name)}</b>`,
        p.owner ? `${src} · ${escapeHtml(p.owner)}` : src,
        `${t.planned}: ${escapeHtml(p.plannedStart)} – ${escapeHtml(p.plannedEnd)}`,
        `${t.progress}: ${Math.round(toPct(p.progress))}% (${t.expected} ${toPct(exp).toFixed(0)}%)`,
        `${t.projectedEnd}: ${proj}`,
        `<span style="color:${statusColors[status]}">● ${t.statuses[status]}</span>`,
      ].join('<br/>');
    },
  };
}
