import { describe, expect, it } from 'vitest';
import { baselineProjects, baselineSupply } from '../data/baseline';
import { interpolateCapacity } from './supply';
import { ProjectSchema, isRealIsoDate, type Project } from '../schema';
import {
  channelTargets,
  computedStatus,
  expectedProgress,
  formatDate,
  parseDate,
  projectedEnd,
  projectStatus,
  assignLanes,
  channelProgress,
  tasksDueBy,
} from './projects';

const p = (patch: Partial<Project> = {}): Project => ({
  id: 'p', name: 'p', channel: 'solar', owner: 'x', power: 500e6,
  plannedStart: '2026-01-01', plannedEnd: '2028-01-01', progress: 0.5, milestones: [], ...patch,
});

describe('expectedProgress', () => {
  it('is linear in time and clamped', () => {
    expect(expectedProgress(p(), '2025-06-01')).toBe(0);
    expect(expectedProgress(p(), '2027-01-01')).toBeCloseTo(0.5, 2);
    expect(expectedProgress(p(), '2030-01-01')).toBe(1);
  });
});

describe('status', () => {
  it('on-track within 10 points, at-risk within 25, else delayed', () => {
    expect(computedStatus(p({ progress: 0.45 }), '2027-01-01')).toBe('on-track');
    expect(computedStatus(p({ progress: 0.3 }), '2027-01-01')).toBe('at-risk');
    expect(computedStatus(p({ progress: 0.1 }), '2027-01-01')).toBe('delayed');
  });
  it('a finished project is on-track; an explicit status wins', () => {
    expect(computedStatus(p({ progress: 1 }), '2030-01-01')).toBe('on-track');
    expect(projectStatus(p({ progress: 0.5, status: 'delayed' }), '2027-01-01')).toBe('delayed');
  });
});

describe('projectedEnd', () => {
  it('keeps the planned end when on schedule', () => {
    expect(formatDate(projectedEnd(p({ progress: 0.6 }), '2027-01-01')!)).toBe('2028-01-01');
  });
  it('extrapolates the current pace when behind', () => {
    // 25% after one year → about four years in total (2028 is a leap year, so it lands a day early).
    const end = formatDate(projectedEnd(p({ progress: 0.25 }), '2027-01-01')!);
    expect(end >= '2029-12-30' && end <= '2030-01-01').toBe(true);
  });
  it('cannot estimate with no progress well after the start', () => {
    expect(projectedEnd(p({ progress: 0 }), '2027-01-01')).toBeNull();
  });
});

describe('lanes', () => {
  it('puts overlapping tasks of a channel in separate lanes', () => {
    const list = [
      p({ id: 'a', plannedStart: '2026-01-01', plannedEnd: '2027-01-01', progress: 1 }),
      p({ id: 'b', plannedStart: '2026-06-01', plannedEnd: '2027-06-01', progress: 1 }),
      p({ id: 'c', plannedStart: '2027-01-01', plannedEnd: '2028-01-01', progress: 1 }),
      p({ id: 'd', channel: 'wind', plannedStart: '2026-06-01', plannedEnd: '2027-06-01', progress: 1 }),
    ];
    const lanes = assignLanes(list, '2030-01-01');
    expect(lanes.get('a')).toBe(0);
    expect(lanes.get('b')).toBe(1);
    expect(lanes.get('c')).toBe(0); // touches a, doesn't overlap
    expect(lanes.get('d')).toBe(0); // other channel
  });
  it('counts a projected delay as occupying the lane', () => {
    const list = [
      p({ id: 'a', plannedStart: '2026-01-01', plannedEnd: '2027-01-01', progress: 0.25 }),
      p({ id: 'b', plannedStart: '2027-01-01', plannedEnd: '2028-01-01', progress: 0 }),
    ];
    expect(assignLanes(list, '2026-07-01').get('b')).toBe(1);
  });
});

describe('capacity', () => {
  it('channel progress is weighted by duration', () => {
    const list = [
      p({ id: 'a', plannedStart: '2026-01-01', plannedEnd: '2027-01-01', progress: 1 }),
      p({ id: 'b', plannedStart: '2027-01-01', plannedEnd: '2030-01-01', progress: 0 }),
    ];
    expect(channelProgress(list, 'solar')).toBeCloseTo(0.25, 2);
    expect(channelProgress(list, 'wind')).toBeNull();
  });
  it('tasks due by a year include that whole year only', () => {
    const list = [
      p({ id: 'a', plannedEnd: '2035-12-31' }),
      p({ id: 'b', plannedEnd: '2036-01-01' }),
      p({ id: 'c', plannedEnd: '2030-06-01' }),
    ];
    expect(tasksDueBy(list, 2035).map((t) => t.id)).toEqual(['a', 'c']);
    expect(tasksDueBy(list, 2050)).toHaveLength(3);
  });
  it('targets are the new capacity the supply scenario needs', () => {
    const t = channelTargets(baselineSupply, 2025, 2030);
    const solar = baselineSupply.sources.find((s) => s.key === 'solar')!;
    expect(t.solar).toBeCloseTo(
      interpolateCapacity(solar.capacity, 2030) - interpolateCapacity(solar.capacity, 2025),
    );
    expect(t.solar).toBeGreaterThan(0);
    expect(t.coal).toBe(0);
    // Electricity import starts in 2030 (the plan rules): in 2030 there is a target, and before that there is none.
    expect(channelTargets(baselineSupply, 2025, 2029).importElectricity).toBe(0);
  });
  it('baseline tasks reference real sources and cover every source', () => {
    const keys = new Set(baselineSupply.sources.map((s) => s.key));
    for (const pr of baselineProjects.projects) expect(keys.has(pr.channel)).toBe(true);
    const used = new Set(baselineProjects.projects.map((x) => x.channel));
    for (const k of keys) expect(used.has(k)).toBe(true);
    const lanes = assignLanes(baselineProjects.projects, baselineProjects.asOf);
    expect(Math.max(...lanes.values())).toBeGreaterThanOrEqual(1);
    const lng = baselineProjects.projects.filter((x) => x.channel === 'lng').map((x) => x.name);
    expect(lng).toEqual(['בחינת אתרים', 'תכנון סטטוטורי', 'יציאה למכרז', 'הקמה']);
    const statuses = new Set(baselineProjects.projects.map((x) => projectStatus(x, baselineProjects.asOf)));
    expect(statuses.size).toBe(3);
  });
});

describe('calendar dates', () => {
  it('isRealIsoDate accepts real days and refuses impossible ones', () => {
    expect(isRealIsoDate('2028-02-29')).toBe(true); // a leap year
    for (const bad of ['2025-13-45', '2025-02-30', '2027-02-29', '2025-00-10', '2025-1-1', '25-01-01', '', 'x']) {
      expect(isRealIsoDate(bad), bad).toBe(false);
    }
  });

  it('parseDate gives NaN for a day that does not exist instead of rolling over', () => {
    expect(parseDate('2025-13-45')).toBeNaN();
    expect(formatDate(parseDate('2025-03-01'))).toBe('2025-03-01');
  });

  it('a project with an impossible date does not pass the schema', () => {
    expect(ProjectSchema.safeParse(p()).success).toBe(true);
    expect(ProjectSchema.safeParse(p({ plannedStart: '2025-13-45' })).success).toBe(false);
    expect(ProjectSchema.safeParse(p({ plannedEnd: '2028-02-30' })).success).toBe(false);
  });
});
