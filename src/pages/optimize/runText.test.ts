import { describe, expect, it } from 'vitest';
import type { Run } from '../../api/client';
import { he } from '../../i18n/he';
import { describeRun, runLabel, statusText } from './runText';

const base = { id: 'r1', createdAt: '2026-01-02T10:00:00Z', runMode: 'follow' } as Run;

describe('run text', () => {
  it('writes the status of each state', () => {
    expect(statusText({ ...base, status: 'queued', queuePosition: 2 })).toBe(he.optimize.status.queued(2));
    expect(statusText({ ...base, status: 'done', seconds: 12 })).toBe(he.optimize.status.done(12));
    expect(statusText({ ...base, status: 'failed', error: 'boom' })).toBe(he.optimize.status.failed('boom'));
    expect(statusText({ ...base, status: 'cancelled' })).toBe(he.optimize.status.cancelled);
  });

  it('puts a run name first in its label', () => {
    const r = { ...base, status: 'done' } as Run;
    expect(runLabel(r)).toBe(describeRun(r));
    expect(runLabel({ ...r, name: 'ניסוי' })).toBe(`ניסוי · ${describeRun(r)}`);
  });
});
