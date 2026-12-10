/**
 * "Does this slot hold edits that no file has?" A slot (a demand or supply preset slot, or the projects list) is
 * unedited while it equals what it was last loaded or saved as, else its preset. Pure functions plus the small
 * memory of "last loaded or saved" values; the stores are read in `slots.ts`.
 */

/** Deep equality of JSON-like values; an object key whose value is `undefined` counts as absent. */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(ao), ...Object.keys(bo)]);
  for (const k of keys) if (!deepEqual(ao[k], bo[k])) return false;
  return true;
}

/** Last loaded or saved value of each slot, by slot key. A slot with no entry is compared with its preset. */
const reference = new Map<string, unknown>();

/** Remembers `value` as the slot's saved state (after a file was loaded into it, or saved from it). */
export function markSaved(slotKey: string, value: unknown): void {
  reference.set(slotKey, structuredClone(value));
}

/** Forgets the slot's saved state (after a reset: it is the preset again). */
export function forgetSaved(slotKey: string): void {
  reference.delete(slotKey);
}

/** Whether the slot's current value differs from what it was last loaded / saved as (else from its preset). */
export function hasUnsavedEdits(slotKey: string, current: unknown, preset: unknown): boolean {
  return !deepEqual(current, reference.has(slotKey) ? reference.get(slotKey) : preset);
}
