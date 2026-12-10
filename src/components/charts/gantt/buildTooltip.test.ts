import { describe, expect, it } from 'vitest';
import type { Project } from '../../../schema';
import { buildTooltip } from './buildTooltip';
import type { GanttCtx, GanttRow } from './ganttTypes';

describe('the task tooltip', () => {
  it('escapes every text that comes from a file, including the planned dates', () => {
    const project = {
      id: 'p',
      name: '<img src=x onerror=alert(1)>',
      channel: 'solar',
      owner: '<b>me</b>',
      plannedStart: '2026-01-01<script>',
      plannedEnd: '2028-01-01"><svg onload=1>',
      progress: 0.5,
      milestones: [],
    } as unknown as Project;
    const ctx = { groups: [], sourceLabel: new Map([['solar', '<i>PV</i>']]), targetYear: 2035, asOf: '2026-06-01' } as unknown as GanttCtx;
    const row = { id: 'p', value: [0, 0, 0, 0, 0], status: 'on-track', project } as GanttRow;
    const html = buildTooltip(ctx).formatter({ seriesId: 'tasks', dataIndex: 0, data: row });
    for (const raw of ['<img', '<script', '<svg', '<i>', '<b>me']) expect(html, raw).not.toContain(raw);
    expect(html).toContain('&lt;img');
    expect(html).toContain('&lt;script&gt;');
  });
});
