import { describe, expect, it } from 'vitest';
import { BACKOFF_MAX_FAILURES, BACKOFF_MAX_MS, retryDelay, shouldGiveUp } from './backoff';

describe('retryDelay', () => {
  it('is the normal interval until something fails', () => {
    expect(retryDelay(0)).toBe(1000);
    expect(retryDelay(0, 3000)).toBe(3000);
  });

  it('doubles from 1 s and stops at 10 s', () => {
    expect([1, 2, 3, 4, 5, 6].map((n) => retryDelay(n))).toEqual([1000, 2000, 4000, 8000, 10_000, 10_000]);
    expect(retryDelay(50)).toBe(BACKOFF_MAX_MS);
  });

  it('never retries faster than a slower normal interval', () => {
    expect([1, 2, 3, 4].map((n) => retryDelay(n, 3000))).toEqual([3000, 3000, 4000, 8000]);
  });
});

describe('shouldGiveUp', () => {
  it('only after the allowed failures in a row', () => {
    expect(shouldGiveUp(BACKOFF_MAX_FAILURES - 1)).toBe(false);
    expect(shouldGiveUp(BACKOFF_MAX_FAILURES)).toBe(true);
  });
});
