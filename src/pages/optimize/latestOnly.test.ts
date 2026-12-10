import { describe, expect, it } from 'vitest';
import { latestOnly } from './latestOnly';

/** A promise resolved from outside, to control the order in which "responses" arrive. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe('latestOnly', () => {
  it('lets only the newest request apply its response, whatever the arrival order', async () => {
    const guard = latestOnly();
    const applied: string[] = [];
    const slow = deferred<string>();
    const fast = deferred<string>();
    const run = async (name: string, response: Promise<string>) => {
      const req = guard.begin();
      const value = await response;
      if (req.isLatest()) applied.push(`${name}:${value}`);
    };
    const first = run('first', slow.promise);
    const second = run('second', fast.promise);
    fast.resolve('B');
    await second;
    slow.resolve('A'); // the old, slow response arrives last and must not overwrite
    await first;
    expect(applied).toEqual(['second:B']);
  });

  it('aborts the previous request when a new one begins', () => {
    const guard = latestOnly();
    const a = guard.begin();
    expect(a.signal.aborted).toBe(false);
    const b = guard.begin();
    expect(a.signal.aborted).toBe(true);
    expect(a.isLatest()).toBe(false);
    expect(b.signal.aborted).toBe(false);
    expect(b.isLatest()).toBe(true);
  });

  it('cancel invalidates and aborts the request in flight', () => {
    const guard = latestOnly();
    const a = guard.begin();
    guard.cancel();
    expect(a.signal.aborted).toBe(true);
    expect(a.isLatest()).toBe(false);
    guard.cancel(); // nothing in flight: harmless
    expect(guard.begin().isLatest()).toBe(true);
  });

  it('ignores an old request that rejects', async () => {
    const guard = latestOnly();
    const applied: string[] = [];
    const failing = deferred<string>();
    const old = (async () => {
      const req = guard.begin();
      try {
        await failing.promise;
      } catch {
        if (req.isLatest()) applied.push('old error shown');
      }
    })();
    guard.begin();
    failing.resolve('x');
    await old;
    expect(applied).toEqual([]);
  });
});
