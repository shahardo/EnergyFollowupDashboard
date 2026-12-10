import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDebouncedWriter } from './debouncedWriter';

describe('createDebouncedWriter', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('turns many sets of one key into one write with the last value', () => {
    const write = vi.fn();
    const w = createDebouncedWriter(write, 200);
    for (let i = 0; i < 50; i++) w.set('a', `v${i}`);
    expect(write).not.toHaveBeenCalled();
    vi.advanceTimersByTime(199);
    expect(write).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith('a', 'v49');
  });

  it('restarts the wait on each set (a trailing write)', () => {
    const write = vi.fn();
    const w = createDebouncedWriter(write, 200);
    w.set('a', '1');
    vi.advanceTimersByTime(150);
    w.set('a', '2');
    vi.advanceTimersByTime(150);
    expect(write).not.toHaveBeenCalled();
    vi.advanceTimersByTime(50);
    expect(write).toHaveBeenCalledExactlyOnceWith('a', '2');
  });

  it('keeps keys independent', () => {
    const write = vi.fn();
    const w = createDebouncedWriter(write, 200);
    w.set('a', '1');
    w.set('b', '2');
    vi.advanceTimersByTime(200);
    expect(write).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenCalledWith('a', '1');
    expect(write).toHaveBeenCalledWith('b', '2');
  });

  it('flush writes every pending value at once and cancels the timers', () => {
    const write = vi.fn();
    const w = createDebouncedWriter(write, 200);
    w.set('a', '1');
    w.set('b', '2');
    w.flush();
    expect(write).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1000);
    expect(write).toHaveBeenCalledTimes(2);
    w.flush(); // nothing pending
    expect(write).toHaveBeenCalledTimes(2);
  });

  it('get sees a pending value until it is written', () => {
    const w = createDebouncedWriter(vi.fn(), 200);
    expect(w.get('a')).toBeUndefined();
    w.set('a', '1');
    expect(w.get('a')).toBe('1');
    vi.advanceTimersByTime(200);
    expect(w.get('a')).toBeUndefined();
  });

  it('remove drops a pending write', () => {
    const write = vi.fn();
    const w = createDebouncedWriter(write, 200);
    w.set('a', '1');
    w.remove('a');
    vi.advanceTimersByTime(500);
    expect(write).not.toHaveBeenCalled();
  });

  it('a failing write does not stop the others', () => {
    const write = vi.fn((k: string) => {
      if (k === 'a') throw new Error('quota');
    });
    const w = createDebouncedWriter(write, 200);
    w.set('a', '1');
    w.set('b', '2');
    expect(() => w.flush()).not.toThrow();
    expect(write).toHaveBeenCalledTimes(2);
  });
});
