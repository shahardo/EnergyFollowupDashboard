import { z } from 'zod';
import { safeSetItem } from './safeStorage';

/** Stores whose saved state was invalid and got repaired during this page load (shown once, see `takeRepaired`). */
const repaired = new Set<string>();

/** Records that a store's saved state had to be repaired. */
export function markRepaired(storeKey: string): void {
  repaired.add(storeKey);
}

/** The stores repaired since the last call; empties the list, so the notification is shown once. */
export function takeRepaired(): string[] {
  const out = [...repaired];
  repaired.clear();
  return out;
}

/**
 * Keeps a copy of the saved blob before a repair replaces it, under `<key>/backup`. The stores overwrite their own key
 * as soon as they hydrate, so without this the user's data would be gone for good.
 */
export function backupRaw(key: string, persisted: unknown): void {
  try {
    safeSetItem(`${key}/backup`, JSON.stringify(persisted));
  } catch {
    /* not serialisable: nothing to keep */
  }
}

type ObjectSchema = z.ZodObject<z.ZodRawShape> | z.ZodEffects<z.ZodObject<z.ZodRawShape>>;

const shapeOf = (schema: ObjectSchema): z.ZodRawShape =>
  schema instanceof z.ZodEffects ? schema.innerType().shape : schema.shape;

/**
 * Repairs an object field by field: a field that fails its own schema takes the value from `base` (or is left out when
 * `base` has none), every valid field is kept. `value` is null when there is nothing to repair from.
 */
export function repairObject<S extends ObjectSchema>(
  schema: S,
  raw: unknown,
  base: z.infer<S> | undefined,
): { value: z.infer<S> | null; repaired: boolean } {
  const whole = schema.safeParse(raw);
  if (whole.success) return { value: whole.data, repaired: false };
  if (base === undefined || typeof raw !== 'object' || raw === null) return { value: base ?? null, repaired: true };
  const src = raw as Record<string, unknown>;
  const fallback = base as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, field] of Object.entries(shapeOf(schema))) {
    const r = field.safeParse(src[k]);
    if (r.success) {
      if (r.data !== undefined) out[k] = r.data;
    } else if (fallback[k] !== undefined) out[k] = fallback[k];
  }
  const fixed = schema.safeParse(out);
  return { value: fixed.success ? fixed.data : base, repaired: true };
}

/**
 * Repairs a list of keyed items (sources, sectors) against the baseline's items of the same keys: each item is repaired
 * on its own, an item the baseline does not know and that is invalid is dropped. Not a list: the baseline's items.
 */
export function repairKeyed<T extends { key: string }>(
  schema: ObjectSchema,
  rawItems: unknown,
  baseItems: T[],
): { items: T[]; repaired: boolean } {
  if (!Array.isArray(rawItems)) return { items: structuredClone(baseItems), repaired: true };
  const items: T[] = [];
  let changed = false;
  for (const raw of rawItems) {
    const key = typeof raw === 'object' && raw !== null ? (raw as { key?: unknown }).key : undefined;
    const base = baseItems.find((b) => b.key === key);
    const r = repairObject(schema, raw, base as z.infer<typeof schema> | undefined);
    if (r.repaired) changed = true;
    if (r.value) items.push(r.value as T);
  }
  return { items, repaired: changed };
}

/** Keeps the items of a list that pass their schema and drops the rest. */
export function repairList<T>(schema: z.ZodType<T>, rawItems: unknown): { items: T[]; repaired: boolean } {
  if (!Array.isArray(rawItems)) return { items: [], repaired: true };
  const items: T[] = [];
  for (const raw of rawItems) {
    const r = schema.safeParse(raw);
    if (r.success) items.push(r.data);
  }
  return { items, repaired: items.length !== rawItems.length };
}
