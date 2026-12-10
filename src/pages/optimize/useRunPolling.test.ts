import { describe, expect, it } from 'vitest';
import type { Run } from '../../api/client';
import { sameRun } from './useRunPolling';

const run = (extra: Partial<Run> = {}): Run => ({ id: 'r1', status: 'running', createdAt: '2026-01-01T00:00:00Z', ...extra });

describe('sameRun', () => {
  it('is true for the same content, even as another object', () => {
    expect(sameRun(run({ queuePosition: 2, warnings: ['a'] }), run({ queuePosition: 2, warnings: ['a'] }))).toBe(true);
  });

  it('sees a changed status, queue position, time, log or warnings', () => {
    expect(sameRun(run(), run({ status: 'done' }))).toBe(false);
    expect(sameRun(run({ queuePosition: 2 }), run({ queuePosition: 1 }))).toBe(false);
    expect(sameRun(run({ seconds: 3 }), run({ seconds: 6 }))).toBe(false);
    expect(sameRun(run({ log: 'a' }), run({ log: 'ab' }))).toBe(false);
    expect(sameRun(run({ warnings: [] }), run({ warnings: ['x'] }))).toBe(false);
  });

  it('treats a missing run as different from a run', () => {
    expect(sameRun(null, run())).toBe(false);
    expect(sameRun(null, null)).toBe(true);
  });
});
