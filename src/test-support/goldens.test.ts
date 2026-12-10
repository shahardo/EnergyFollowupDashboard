import { describe, expect, it } from 'vitest';
import { DEMAND_PRESETS, SUPPLY_PRESETS } from '../data/baseline';
import { goldenFor } from './goldens';

/** Relative tolerance of the comparison: far below any real change in a calculation, above the last-digit noise. */
const REL_TOL = 1e-12;

/**
 * The path of the first difference between two JSON values, or null when they match. Numbers match within REL_TOL
 * (the same engine gives different last digits on another Node / V8 version or platform); everything else exactly.
 */
function firstDifference(a: unknown, b: unknown, path = '$'): string | null {
  if (typeof a === 'number' && typeof b === 'number') {
    return Math.abs(a - b) <= REL_TOL * Math.max(1, Math.abs(a), Math.abs(b)) ? null : `${path}: ${a} vs ${b}`;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return `${path}: length ${a.length} vs ${b.length}`;
    for (let i = 0; i < a.length; i++) {
      const d = firstDifference(a[i], b[i], `${path}[${i}]`);
      if (d) return d;
    }
    return null;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length || ka.some((k) => !(k in b))) return `${path}: keys differ`;
    for (const k of ka) {
      const d = firstDifference((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`);
      if (d) return d;
    }
    return null;
  }
  return a === b ? null : `${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`;
}

describe('firstDifference', () => {
  it('ignores last-digit noise but not a real change, a missing key or a different length', () => {
    expect(firstDifference({ k: 0.6134995744167635 }, { k: 0.6134995744167634 })).toBeNull();
    expect(firstDifference({ k: 1.0 }, { k: 1.000001 })).toContain('$.k');
    expect(firstDifference({ a: 1 }, { b: 1 })).toContain('keys differ');
    expect(firstDifference([1, 2], [1])).toContain('length');
    expect(firstDifference({ s: 'x' }, { s: 'y' })).toContain('$.s');
  });
});

// The reference files of the Python engine must match the current engine: after changing a calculation run `npm run goldens`.
describe('goldens for the Python engine are up to date', () => {
  it.each(DEMAND_PRESETS.flatMap((d) => SUPPLY_PRESETS.map((p) => [d, p] as const)))('%s-%s', async (d, p) => {
    const file = (await import(`../../backend/tests/goldens/${d}-${p}.json`)).default;
    expect(firstDifference(file, JSON.parse(JSON.stringify(goldenFor(d, p))))).toBeNull();
  });
});
