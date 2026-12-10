import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { boundaryStateFromError, boundaryShouldReset, PERSISTED_KEYS, resetSavedData } from './errorReset';

/** Every `name: 'energy-dashboard/…'` a store persists under, read from the store sources. */
function persistedNames(): string[] {
  const dir = join(__dirname, '../../store');
  const names: string[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts') && !x.endsWith('.test.ts'))) {
    for (const m of readFileSync(join(dir, f), 'utf8').matchAll(/name: '(energy-dashboard\/[^']+)'/g)) names.push(m[1]!);
  }
  return names;
}

describe('error boundary helpers', () => {
  it('lists every persisted store except the server token', () => {
    const expected = persistedNames().filter((n) => n !== 'energy-dashboard/api');
    expect(expected.length).toBeGreaterThan(5);
    expect([...PERSISTED_KEYS].sort()).toEqual([...expected].sort());
  });

  it('removes the saved data (and the backups) but nothing else', () => {
    const store = new Map<string, string>([
      ...PERSISTED_KEYS.flatMap((k) => [[k, '{}'] as [string, string], [`${k}/backup`, '{}'] as [string, string]]),
      ['energy-dashboard/api', '{"token":"x"}'],
      ['other-app', '1'],
    ]);
    resetSavedData((k) => void store.delete(k));
    expect([...store.keys()].sort()).toEqual(['energy-dashboard/api', 'other-app']);
  });

  it('turns a thrown value into the boundary state', () => {
    const e = new Error('boom');
    expect(boundaryStateFromError(e)).toEqual({ error: e });
    expect(boundaryStateFromError('text').error).toBeInstanceOf(Error);
  });

  it('recovers when the reset key changes, not otherwise', () => {
    expect(boundaryShouldReset('/plan', '/plan')).toBe(false);
    expect(boundaryShouldReset('/plan', '/optimize')).toBe(true);
    expect(boundaryShouldReset(undefined, undefined)).toBe(false);
  });
});
