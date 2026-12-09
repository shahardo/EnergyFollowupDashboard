import { describe, expect, it } from 'vitest';
import { catalog } from '../../data/catalog';
import { hasSectorIcon } from './SectorIcon';

describe('sector icons', () => {
  it('has a glyph for every sector and sub-sector of the catalogue', () => {
    const keys = catalog.sectors.flatMap((s) => [s.key, ...(s.subSectors ?? []).map((x) => x.key)]);
    expect(keys.filter((k) => !hasSectorIcon(k))).toEqual([]);
  });
});
