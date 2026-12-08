import { describe, expect, it } from 'vitest';
import { catalog } from '../../data/catalog';
import { hasSourceIcon } from './SourceIcon';

describe('source icons', () => {
  it('has a glyph for every source of the catalogue', () => {
    const missing = catalog.sources.map((s) => s.key).filter((k) => !hasSourceIcon(k));
    expect(missing).toEqual([]);
  });
});
