import type { DemandScenario, SectorDemand, SubSector } from '../schema';
import { baselineDemand } from './baseline';
import { splitSectors } from './catalog';
import { omit } from '../utils/omit';
import { mergeByBaseline } from './mergeByBaseline';

/** Rounding to a whole J (so the parts are clean numbers in the file). */
const rJ = (x: number) => Math.round(x);

/**
 * Split sectors (heating and cooling, industrial heat) that are missing from the scenario: taken from the scenario's own original sector, in the shares
 * of the catalogue (electricity, fuels, gas), and the same part is removed from the original. So the total demand of an old scenario does not change.
 */
function splitMissing(sectors: SectorDemand[], base: DemandScenario): SectorDemand[] {
  let out = sectors;
  for (const c of splitSectors) {
    const parent = out.find((s) => s.key === c.parent);
    if (out.some((s) => s.key === c.key) || !parent) continue;
    const label = base.sectors.find((s) => s.key === c.key)?.label ?? c.key;
    const take = rJ(parent.baseEnergy * c.split.elec);
    const ne = parent.nonElectric;
    const neTake = ne && { fuels: rJ(ne.fuels * c.split.fuels), gas: rJ(ne.gas * c.split.gas) };
    const rest = omit(parent, 'subSectors', 'nonElectric');
    const heat: SectorDemand = {
      ...rest,
      key: c.key,
      label,
      baseEnergy: take,
      ...(ne && neTake ? { nonElectric: { ...ne, fuels: neTake.fuels, gas: neTake.gas } } : {}),
    };
    const reduced: SectorDemand = {
      ...parent,
      baseEnergy: parent.baseEnergy - take,
      ...(ne && neTake
        ? { nonElectric: { ...ne, fuels: ne.fuels - neTake.fuels, gas: ne.gas - neTake.gas } }
        : {}),
    };
    out = [...out.map((s) => (s === parent ? reduced : s)), heat];
  }
  if (out === sectors) return sectors;
  // The base order (stable sort; sectors the base does not know stay at the end).
  const rank = new Map(base.sectors.map((s, i) => [s.key, i]));
  const at = (k: string) => rank.get(k) ?? Infinity;
  return out
    .map((x, i) => ({ x, i }))
    .sort((a, b) => at(a.x.key) - at(b.x.key) || a.i - b.i)
    .map(({ x }) => x);
}

/** Old sector labels that were replaced by the base label. */
const LEGACY_LABELS: Record<string, string[]> = { transport: ['תחבורה (חשמול)', 'תחבורה (חשמל)'] };

/** A sector from an earlier version: an old label is replaced, and non-electric demand (if missing) comes from the base. */
function upgradeSector(s: SectorDemand, base: SectorDemand | undefined): SectorDemand {
  if (!base) return s;
  const relabel = LEGACY_LABELS[s.key]?.includes(s.label) && s.label !== base.label;
  const addNonElectric = s.nonElectric === undefined && base.nonElectric !== undefined;
  // Sub-sectors come without the base's yearly series: the sector keeps its own (parametric) demand.
  const plainSubs = (subs: SubSector[]) => subs.map((x) => structuredClone(omit(x, 'series')));
  const addSubs = s.subSectors === undefined && base.subSectors !== undefined;
  // Sub-sectors added to the base later (aviation, shipping) join an older list with zero shares: totals don't change.
  const newSubs =
    s.subSectors && base.subSectors ? base.subSectors.filter((b) => !s.subSectors!.some((x) => x.key === b.key)) : [];
  if (!relabel && !addNonElectric && !addSubs && !newSubs.length) return s;
  return {
    ...s,
    ...(relabel ? { label: base.label } : {}),
    ...(addNonElectric ? { nonElectric: { ...base.nonElectric! } } : {}),
    ...(addSubs ? { subSectors: plainSubs(base.subSectors!) } : {}),
    ...(newSubs.length
      ? {
          subSectors: [
            ...s.subSectors!,
            ...plainSubs(newSubs).map((x) => ({ ...x, elecShare: 0, fuelShare: 0, ...(s.series ? { series: [{ year: s.series[0]!.year, electricity: 0, fuels: 0, gas: 0 }] } : {}) })),
          ],
        }
      : {}),
  };
}

/**
 * Updates a demand scenario from an earlier version: missing sectors (for example "Palestinian Authority") are added with the base values,
 * and the sector order is the base order (sectors the base does not know stay at the end).
 * A scenario without measures gets the base's efficiency and saving; a scenario with explicit values keeps them.
 * A sector without nonElectric gets the base's, and an old label ("תחבורה (חשמול)") is replaced by the base label.
 * Missing heating and cooling and industrial heat sectors are split from the original sector (the total does not change), and transport without sub-sectors
 * gets the base's five sub-sectors.
 * `base` is the ready-made scenario to complete from (default: medium demand).
 * A scenario that is already up to date is returned as is.
 */
export function upgradeDemand(scenario: DemandScenario, base: DemandScenario = baselineDemand): DemandScenario {
  const merged = mergeByBaseline(splitMissing(scenario.sectors, base), base.sectors);
  const byKey = new Map(base.sectors.map((s) => [s.key, s]));
  const upgraded = merged.map((s) => upgradeSector(s, byKey.get(s.key)));
  const sectors = upgraded.every((s, i) => s === merged[i]) ? merged : upgraded;
  const needMeasures = scenario.measures === undefined && base.measures !== undefined;
  if (sectors === scenario.sectors && !needMeasures) return scenario;
  return {
    ...scenario,
    sectors,
    ...(needMeasures ? { measures: { ...base.measures! } } : {}),
  };
}
