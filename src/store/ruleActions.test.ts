import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { computeDemandSeries } from '../model/series';
import { fuelBandOf, ruleCapacity } from '../model/rules';
import { interpolateCapacity } from '../model/supply';
import { fromGW, toGW } from '../model/units';
import { useDemandStore } from './demandStore';
import { linkStores } from './linkStores';
import { useSupplyStore } from './supplyStore';
import { useUiStore } from './uiStore';

const st = () => useSupplyStore.getState();
const source = (key: string) => st().scenario.sources.find((s) => s.key === key)!;
const totals = () => computeDemandSeries(useDemandStore.getState().scenario).totals;

describe('rule actions of the supply store', () => {
  beforeAll(() => void linkStores());
  beforeEach(() => {
    useDemandStore.getState().select('medium');
    st().select('declared');
    st().reset();
  });

  it('setRule rewrites the channel curve from the rule and refills the gas', () => {
    const gasBefore = source('gas').capacity;
    st().setRule('solar', { rate: fromGW(2) }, totals());
    expect(source('solar').rule).toMatchObject({ mode: 'rule', rate: fromGW(2) });
    const fleet = interpolateCapacity(source('solar').capacity, 2025);
    expect(interpolateCapacity(source('solar').capacity, 2040)).toBeCloseTo(
      Math.min(fleet + ruleCapacity(source('solar').rule!, 2040), source('solar').maxPower ?? Infinity),
      -7,
    );
    expect(source('gas').capacity).not.toEqual(gasBefore);
  });

  it('undo restores the scenario from before the first rule edit, also after a slider drag of many steps', () => {
    const before = st().scenario;
    st().setRule('solar', { rate: fromGW(1.7) }, totals());
    st().setRule('solar', { rate: fromGW(1.9) }, totals());
    st().setRule('solar', { rate: fromGW(2.1) }, totals());
    expect(st().previous).toBe(before);
    st().undoAutoFill();
    expect(st().scenario).toBe(before);
  });

  it('editing the points detaches the rule; attachRule writes the curve from the rule again', () => {
    const ruleCurve = source('solar').capacity;
    st().updateSource('solar', { capacity: ruleCurve.map((p) => ({ ...p, power: p.power + (p.year > 2025 ? fromGW(1) : 0) })) });
    expect(source('solar').rule?.mode).toBe('points');
    st().attachRule('solar', totals());
    expect(source('solar').rule?.mode).toBe('rule');
    expect(source('solar').capacity.map((p) => Math.round(p.power / 1e7))).toEqual(
      ruleCurve.map((p) => Math.round(p.power / 1e7)),
    );
  });

  it('a detached rule stays detached when another rule is edited and keeps its fields', () => {
    st().updateSource('solar', { capacity: source('solar').capacity.map((p) => ({ ...p, power: p.power + 1e9 })) });
    const rule = source('solar').rule;
    st().setFuelBand('importClean', { share: 0.3 });
    expect(source('solar').rule).toEqual(rule);
    expect(source('importClean').rule?.total).toBeCloseTo(0.3, 9);
  });

  it('editing a rule beyond what the plan params can say survives a fuel-share edit', () => {
    st().setRule('solar', { start: 2030, initial: fromGW(3) }, totals());
    const rule = source('solar').rule;
    st().setFuelBand('hydrogenImport', { share: 0.2 });
    expect(source('solar').rule).toEqual(rule);
  });

  it('setFuelBand writes the band as a rule, keeps the other field, and is one undo step', () => {
    const before = st().scenario;
    const start = fuelBandOf(source('hydrogenImport').rule!, 2050).start;
    st().setFuelBand('hydrogenImport', { share: 0.25 });
    expect(fuelBandOf(source('hydrogenImport').rule!, 2050)).toEqual({ share: 0.25, start });
    st().setFuelBand('hydrogenImport', { start: 2036 });
    expect(fuelBandOf(source('hydrogenImport').rule!, 2050)).toEqual({ share: 0.25, start: 2036 });
    expect(source('importFossil').rule?.mode).toBe('residual');
    expect(st().scenario.sources.find((s) => s.key === 'gas')!.capacity).toEqual(before.sources.find((s) => s.key === 'gas')!.capacity);
    st().undoAutoFill();
    expect(st().scenario).toBe(before);
  });

  it('setHorizonPower lands a rule channel on the target and keeps it a rule', () => {
    st().setHorizonPower({ geothermal: fromGW(2) }, 2050, totals());
    expect(source('geothermal').rule?.mode).toBe('rule');
    expect(toGW(interpolateCapacity(source('geothermal').capacity, 2050))).toBeCloseTo(2, 1);
  });

  it('setHorizonPower scales the points of a channel without a rule', () => {
    const before = toGW(interpolateCapacity(source('wind').capacity, 2050));
    st().setHorizonPower({ wind: fromGW(before + 1) }, 2050, totals());
    expect(toGW(interpolateCapacity(source('wind').capacity, 2050))).toBeCloseTo(before + 1, 1);
  });

  it('the supply limit is a display setting: persisted shape, nothing written to the scenario', () => {
    const before = st().scenario;
    useUiStore.getState().setSupplyLimit('limited');
    expect(useUiStore.getState().supplyLimit).toBe('limited');
    expect(st().scenario).toBe(before);
    useUiStore.getState().setSupplyLimit('free');
  });
});
