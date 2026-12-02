import { describe, expect, it } from 'vitest';
import { sectorColors, sourceColors } from '../components/charts/palette';
import { DEMAND_PRESETS, demandPresets, SUPPLY_PRESETS, supplyPresets } from './baseline';
import { catalog, withChannelDefaults } from './catalog';
import policyDeclared from './policies/supply-declared.json';
import policyReference from './policies/supply-reference.json';
import policyTested from './policies/supply-tested.json';
import { defaultMaxPower, trilemmaScores } from './trilemma';
import { baselineProjects } from './baseline';
import { he } from '../i18n/he';

const sectorKeys = catalog.sectors.map((s) => s.key);
const subKeys = catalog.sectors.flatMap((s) => (s.subSectors ?? []).map((x) => x.key));
const sourceKeys = catalog.sources.map((s) => s.key);

describe('catalog: dashboard side', () => {
  it.each(DEMAND_PRESETS)('every %s demand sector and sub-sector is in the catalogue, and vice versa', (p) => {
    const d = demandPresets[p];
    expect(d.sectors.map((s) => s.key)).toEqual(sectorKeys);
    expect(d.sectors.flatMap((s) => (s.subSectors ?? []).map((x) => x.key))).toEqual(subKeys);
  });
  it('every catalogue sector maps to a model commodity (directly or through its sub-sectors)', () => {
    for (const s of catalog.sectors) expect(s.commodity ?? s.subSectors?.length).toBeTruthy();
  });
  it('sub-sector shares sum to 1', () => {
    for (const s of catalog.sectors.filter((x) => x.subSectors)) {
      expect(s.subSectors!.reduce((a, x) => a + x.elecShare, 0)).toBeCloseTo(1, 12);
      expect(s.subSectors!.reduce((a, x) => a + x.fuelShare, 0)).toBeCloseTo(1, 12);
    }
  });
  it.each(DEMAND_PRESETS.flatMap((d) => SUPPLY_PRESETS.map((p) => [d, p] as const)))(
    'every %s/%s supply source is in the catalogue, in catalogue order',
    (d, p) => expect(supplyPresets[d][p].sources.map((s) => s.key)).toEqual(sourceKeys),
  );
  it('every sector, sub-sector and source has a colour, and every source sample scores, a cap and tasks', () => {
    for (const k of [...sectorKeys, ...subKeys]) expect(sectorColors[k], k).toBeDefined();
    const tasks = new Set(baselineProjects.projects.map((t) => t.channel));
    for (const k of sourceKeys) {
      expect(sourceColors[k], k).toBeDefined();
      expect(trilemmaScores[k], k).toBeDefined();
      expect(k in defaultMaxPower, k).toBe(true);
      expect(tasks.has(k), k).toBe(true);
    }
  });
  it('policy templates list only what a policy varies; the channel data comes from the catalogue', () => {
    const allowed = new Set(['key', 'enabled', 'capacity', 'retireYear', 'maxPower']);
    for (const t of [policyReference, policyDeclared, policyTested]) {
      expect(t.data.sources.map((s) => s.key)).toEqual(sourceKeys);
      for (const s of t.data.sources) expect(Object.keys(s).filter((k) => !allowed.has(k)), s.key).toEqual([]);
    }
  });
  it('a template source gets the channel defaults, and its own fields win', () => {
    const lng = catalog.sources.find((s) => s.key === 'lng')!;
    const full = withChannelDefaults({ key: 'lng', capacityFactor: 0.9 });
    expect(full.label).toBe(lng.defaults.label);
    expect(full.earliestYear).toBe(lng.defaults.earliestYear);
    expect(full.capacityFactor).toBe(0.9);
    expect(withChannelDefaults({ key: 'unknown' })).toEqual({ key: 'unknown' });
  });
  it('the generated presets carry every default of their channel', () => {
    for (const s of supplyPresets.medium.declared.sources) {
      const defaults = catalog.sources.find((c) => c.key === s.key)!.defaults;
      for (const [k, v] of Object.entries(defaults)) expect(s[k as keyof typeof s], `${s.key}.${k}`).toEqual(v);
    }
  });
  it('every source has a known category, and every category a name and sources', () => {
    for (const s of catalog.sources) expect(catalog.sourceCategories, s.key).toContain(s.category);
    for (const k of catalog.sourceCategories) {
      expect(he.groups.categories[k], k).toBeDefined();
      expect(catalog.sources.some((s) => s.category === k), k).toBe(true);
    }
  });
  it('model technologies are not claimed twice', () => {
    const techs = catalog.sources.map((s) => s.technology);
    expect(new Set(techs).size).toBe(techs.length);
  });
});
