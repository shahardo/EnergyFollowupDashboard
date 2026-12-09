import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, isAbortError } from './client';

/** A fetch that never answers until its signal aborts (then it rejects like a real one). */
function hangingFetch() {
  return vi.fn((_url: string, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      const abort = () => reject(new DOMException('aborted', 'AbortError'));
      if (init?.signal?.aborted) abort(); // a real fetch rejects at once for a signal that is already aborted
      else init?.signal?.addEventListener('abort', abort);
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('client abort handling', () => {
  it('a normal call returns the parsed body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ id: 'r1', status: 'done', createdAt: '2026-01-01T00:00:00Z' }), { status: 200 })));
    expect(await api.getRun('r1')).toMatchObject({ id: 'r1' });
  });

  it('a call aborted by the caller rejects with an abort error, not an ApiError', async () => {
    vi.stubGlobal('fetch', hangingFetch());
    const ctrl = new AbortController();
    const pending = api.getRun('r1', { signal: ctrl.signal });
    ctrl.abort();
    const err = await pending.catch((e: unknown) => e);
    expect(isAbortError(err)).toBe(true);
    expect(err).not.toBeInstanceOf(ApiError);
  });

  it('an already aborted signal never reaches the network result', async () => {
    vi.stubGlobal('fetch', hangingFetch());
    const ctrl = new AbortController();
    ctrl.abort();
    expect(isAbortError(await api.getResult('r1', { signal: ctrl.signal }).catch((e: unknown) => e))).toBe(true);
  });

  it('a timeout is an ApiError (shown to the user), not a silent abort', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', hangingFetch());
    const pending = api.getRun('r1').catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(30_001);
    const err = await pending;
    expect(err).toBeInstanceOf(ApiError);
    expect(isAbortError(err)).toBe(false);
  });
});
