/** Pure helpers of the error boundary (kept out of the component so they can be tested without a DOM). */

/**
 * The localStorage keys of every persisted store except `energy-dashboard/api` (the run token is kept). A test checks
 * this list against the stores' own `name:` fields, so a new persisted store cannot be forgotten here.
 */
export const PERSISTED_KEYS = [
  'energy-dashboard/compare',
  'energy-dashboard/demand',
  'energy-dashboard/model-assumptions',
  'energy-dashboard/priority',
  'energy-dashboard/projects',
  'energy-dashboard/supply',
  'energy-dashboard/ui',
] as const;

/** Removes the saved data (and the `<key>/backup` copies that repairs leave) through `remove`, a safe storage remover. */
export function resetSavedData(remove: (key: string) => void): void {
  for (const key of PERSISTED_KEYS) {
    remove(key);
    remove(`${key}/backup`);
  }
}

/** The boundary's state for a thrown value (anything can be thrown, so a non-Error is wrapped). */
export function boundaryStateFromError(error: unknown): { error: Error } {
  return { error: error instanceof Error ? error : new Error(String(error)) };
}

/** The boundary clears its error when its reset key (the route, the run on display) changes. */
export const boundaryShouldReset = (prev: string | undefined, next: string | undefined): boolean => prev !== next;
