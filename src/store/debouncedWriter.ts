/** Per-key trailing debounce for storage writes: many `set`s of a key become one write of its last value. */
export interface DebouncedWriter {
  /** Schedules `value` for `key`; each call restarts that key's wait. */
  set(key: string, value: string): void;
  /** The value waiting to be written for `key`, if any (so a read right after a write sees it). */
  get(key: string): string | undefined;
  /** Drops the pending write of `key`. */
  remove(key: string): void;
  /** Writes every pending value now (page hide / close) and clears the timers. */
  flush(): void;
}

/**
 * Wraps `write` so that it runs once per key, `delayMs` after the key's last `set`. A throwing `write` (a full or
 * blocked storage) never stops the other keys.
 */
export function createDebouncedWriter(write: (key: string, value: string) => void, delayMs: number): DebouncedWriter {
  const pending = new Map<string, string>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  const run = (key: string) => {
    const value = pending.get(key);
    pending.delete(key);
    timers.delete(key);
    if (value === undefined) return;
    try {
      write(key, value);
    } catch {
      /* the caller's storage failed: nothing to do */
    }
  };

  return {
    set(key, value) {
      pending.set(key, value);
      clearTimeout(timers.get(key));
      timers.set(key, setTimeout(() => run(key), delayMs));
    },
    get: (key) => pending.get(key),
    remove(key) {
      clearTimeout(timers.get(key));
      timers.delete(key);
      pending.delete(key);
    },
    flush() {
      for (const key of [...pending.keys()]) {
        clearTimeout(timers.get(key));
        run(key);
      }
    },
  };
}
