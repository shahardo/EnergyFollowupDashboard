import { describe, expect, it } from 'vitest';
import { demandPresets } from '../data/baseline';
import { baselineSupply } from '../data/baseline';
import { fuelRulesOf, fuelShares, measureNonElectric, projectNonElectric } from './carriers';
import { fuelBandRule } from './rules';
import { projectDemand } from './demand';
import { yearRange } from './years';

describe('projectNonElectric', () => {
  const d = demandPresets.high;
  const pts = projectNonElectric(d, projectDemand(d));
  it('starts at the base values', () => {
    const t0 = pts.find((p) => p.sector === 'transport' && p.year === d.baseYear)!;
    expect(t0.fuels).toBe(d.sectors.find((s) => s.key === 'transport')!.nonElectric!.fuels);
  });
  it('lets electrification displace transport fuels, never below zero', () => {
    const t = pts.filter((p) => p.sector === 'transport');
    expect(t.every((p) => p.fuels >= 0)).toBe(true);
    expect(t[t.length - 1]!.fuels).toBeLessThan(t[0]!.fuels);
  });
  it('grows direct gas with its growth rate', () => {
    const ind = pts.filter((p) => p.sector === 'industrialHeat');
    expect(ind[ind.length - 1]!.gas).toBeGreaterThan(ind[0]!.gas);
  });
});

describe('measureNonElectric', () => {
  it('applies the scenario measures to the non-electric totals', () => {
    const d = { ...demandPresets.medium, measures: { efficiency: 0.07, saving: 0.07 } };
    const years = yearRange(d.baseYear, d.horizonYear);
    const m = measureNonElectric(d, projectNonElectric(d, projectDemand(d)), years);
    const last = m.fuels[m.fuels.length - 1];
    expect(last!.netEnergy / (last!.grossEnergy * 0.93 * 0.93)).toBeCloseTo(1, 12);
    expect(m.fuels[0]!.netEnergy).toBe(m.fuels[0]!.grossEnergy);
  });
});

describe('fuelShares', () => {
  const rules = fuelRulesOf(baselineSupply.sources);
  it('ramps clean fuels and hydrogen from their start years, fossil fills the rest', () => {
    expect(fuelShares(2029, rules)).toEqual({ importClean: 0, hydrogenImport: 0, importFossil: 1 });
    const s = fuelShares(2050, rules);
    expect(s.importClean).toBeCloseTo(0.2);
    expect(s.hydrogenImport).toBeCloseTo(0.1);
    expect(s.importClean + s.hydrogenImport + s.importFossil).toBeCloseTo(1);
    expect(fuelShares(2039, rules).hydrogenImport).toBe(0);
  });
  it('scales clean + hydrogen down when they exceed 1', () => {
    const big = { importClean: fuelBandRule(0.8, 2025, 2050), hydrogenImport: fuelBandRule(0.8, 2025, 2050) };
    const s = fuelShares(2050, big);
    expect(s.importClean + s.hydrogenImport).toBeCloseTo(1);
    expect(s.importFossil).toBe(0);
  });
  it('reads a source without a rule as no share (all fossil)', () => {
    expect(fuelShares(2050, {})).toEqual({ importClean: 0, hydrogenImport: 0, importFossil: 1 });
    expect(fuelRulesOf(baselineSupply.sources.filter((s) => s.key !== 'importClean')).importClean).toBeUndefined();
  });
});
