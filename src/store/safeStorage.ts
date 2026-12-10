import { createJSONStorage, type StateStorage } from 'zustand/middleware';
import { createDebouncedWriter } from './debouncedWriter';

/** The wait before a changed store is written: a slider drag changes the store many times a second. */
export const WRITE_DELAY_MS = 200;

let failureHandler: ((e: unknown) => void) | null = null;
let failure: { error: unknown } | null = null;

/**
 * Registers what to do when a write to localStorage fails (a full quota, blocked storage), called once: from then on
 * the app works but forgets its state when the page closes. A failure that came before the handler is delivered now.
 * (A callback, so this file stays free of React and the notification library.)
 */
export function onStorageFailure(handler: (e: unknown) => void): void {
  failureHandler = handler;
  if (failure) handler(failure.error);
}

/** Remembers the first write failure and tells the handler (once). */
function reportFailure(error: unknown): void {
  if (failure) return;
  failure = { error };
  failureHandler?.(error);
}

/** A localStorage that does not throw: if access fails (private mode, blocked storage), the app keeps working without saving. */
const raw = {
  getItem: (k: string): string | null => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  setItem: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch (e) {
      reportFailure(e); // the app goes on without saving; the user is told once
    }
  },
  removeItem: (k: string) => {
    try {
      localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
  },
};

/** Store writes wait 200 ms and merge (each change is 100+ KB of JSON); a hidden or closing page flushes them. */
const writer = createDebouncedWriter(raw.setItem, WRITE_DELAY_MS);
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') writer.flush();
  });
  window.addEventListener('pagehide', () => writer.flush());
}

const safe: StateStorage = {
  getItem: (k) => writer.get(k) ?? raw.getItem(k),
  setItem: (k, v) => writer.set(k, v),
  removeItem: (k) => {
    writer.remove(k);
    raw.removeItem(k);
  },
};

/** Writes one value through the safe storage (a failure is ignored). */
export function safeSetItem(k: string, v: string): void {
  writer.remove(k);
  raw.setItem(k, v);
}

/** JSON storage for the Zustand stores, over the safe localStorage. */
/** Removes one value through the safe storage (a failure is ignored). */
export function safeRemoveItem(k: string): void {
  void safe.removeItem(k);
}

/** Writes every pending store change now (also done when the page is hidden or closed). */
export function flushStorage(): void {
  writer.flush();
}

export const safeJSONStorage = createJSONStorage(() => safe);
