/**
 * Completes a list (sectors or sources) from a base list: missing items are added as a copy of the base, and the order is the base order
 * (stable sort; items the base does not know stay at the end, in their original order).
 * When there is nothing to complete, returns the original list as is.
 */
export function mergeByBaseline<T extends { key: string }>(items: T[], baseline: readonly T[]): T[] {
  const have = new Set(items.map((x) => x.key));
  const missing = baseline.filter((b) => !have.has(b.key));
  if (missing.length === 0) return items;
  const rank = new Map(baseline.map((b, i) => [b.key, i]));
  const at = (k: string) => rank.get(k) ?? Infinity;
  return [...items, ...structuredClone(missing)]
    .map((x, i) => ({ x, i }))
    .sort((a, b) => at(a.x.key) - at(b.x.key) || a.i - b.i)
    .map(({ x }) => x);
}
