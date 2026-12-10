import { createContext, createElement, useCallback, useContext, useEffect, useId, useMemo, useState, type ReactNode } from 'react';

/** The high value of one chart, by its unit. */
interface Entry {
  unit: string;
  max: number;
}

interface Ctx {
  entries: Record<string, Entry>;
  report: (id: string, entry: Entry | null) => void;
}

const SharedScaleContext = createContext<Ctx | null>(null);

/**
 * Wraps several charts (for example demand and supply side by side) so that charts in the same unit get the same Y-axis top.
 * Each chart reports its high value; a chart in another unit (for example BCM against toe) keeps its own scale.
 */
export function SharedScaleProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const report = useCallback((id: string, entry: Entry | null) => {
    setEntries((prev) => {
      const old = prev[id];
      if (entry === null) {
        if (!old) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      }
      if (old && old.unit === entry.unit && old.max === entry.max) return prev;
      return { ...prev, [id]: entry };
    });
  }, []);
  const value = useMemo(() => ({ entries, report }), [entries, report]);
  return createElement(SharedScaleContext.Provider, { value }, children);
}

/**
 * The high value shared by charts in the same unit (including this chart), or null outside a SharedScaleProvider.
 */
export function useSharedScale(unit: string, ownMax: number): number | null {
  const ctx = useContext(SharedScaleContext);
  const id = useId();
  const report = ctx?.report;
  useEffect(() => {
    report?.(id, { unit, max: ownMax });
  }, [report, id, unit, ownMax]);
  useEffect(() => () => report?.(id, null), [report, id]);
  if (!ctx) return null;
  let max = ownMax;
  for (const [k, e] of Object.entries(ctx.entries)) if (k !== id && e.unit === unit) max = Math.max(max, e.max);
  return max;
}
