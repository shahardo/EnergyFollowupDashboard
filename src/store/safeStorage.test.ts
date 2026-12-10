import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A localStorage whose writes fail like a full quota. */
const fullStorage = () => ({
  getItem: () => null,
  setItem: () => {
    throw new DOMException('quota', 'QuotaExceededError');
  },
  removeItem: () => undefined,
});

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

describe('safeStorage write failures', () => {
  it('tells the handler once, however many writes fail', async () => {
    vi.stubGlobal('localStorage', fullStorage());
    const { onStorageFailure, safeSetItem } = await import('./safeStorage');
    const handler = vi.fn();
    onStorageFailure(handler);
    safeSetItem('a', '1');
    safeSetItem('b', '2');
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0]![0]).toBeInstanceOf(DOMException);
  });

  it('delivers a failure that happened before the handler was registered', async () => {
    vi.stubGlobal('localStorage', fullStorage());
    const { onStorageFailure, safeSetItem } = await import('./safeStorage');
    safeSetItem('a', '1');
    const handler = vi.fn();
    onStorageFailure(handler);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('does nothing while writes work', async () => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    });
    const { onStorageFailure, safeSetItem } = await import('./safeStorage');
    const handler = vi.fn();
    onStorageFailure(handler);
    safeSetItem('a', '1');
    expect(handler).not.toHaveBeenCalled();
    expect(data.get('a')).toBe('1');
  });
});
