import type { RunParameters, RunTechnology, Span } from '../../api/client';
import { he } from '../../i18n/he';
import type { RowIcon } from './RowLabel';

/** A yearly price in a few words: none ("0"), flat, or from the first to the last price ($/t). */
function pathText(prices: number[]): string {
  const paid = prices.filter((v) => v > 0);
  if (paid.length === 0) return '0';
  const first = paid[0];
  const last = prices[prices.length - 1];
  return prices.every((v) => v === first) || first === last ? `${formatNumber(first!)}` : `${formatNumber(first!)} → ${formatNumber(last!)}`;
}

/** The carbon price of a run in a few words. Old runs: their single price. */
function carbonText(s: RunParameters['system']): string {
  return pathText(s.carbonPrice ?? [s.emissionPenalty ?? 0]);
}

/** A table cell: a number (formatted for display, raw in the CSV), text, or missing. */
export type Cell = string | number | null;
/** A table: headers and rows. */
export interface ParamTable {
  head: string[];
  rows: Cell[][];
  /** The icon of each row's first cell (demand, technologies and fuels tables). */
  rowIcons?: RowIcon[];
}
/** The panel shows every 5th year of the per-year tables; the CSV keeps them all. */
export const DISPLAY_YEAR_STEP = 5;

/** The indices of the years to show: every `step`-th year counted from the first, and always the last. */
export function yearIndices(years: number[], step: number): number[] {
  return years.map((_, i) => i).filter((i) => step <= 1 || (years[i]! - years[0]!) % step === 0 || i === years.length - 1);
}
/** The tables of the parameters panel. */
export type ParamSection = 'system' | 'carbon' | 'demand' | 'technologies' | 'fuels';
/** A technology group for filtering (all = all of them). */
export type TechGroup = 'all' | RunTechnology['group'];

const span = (s: Span | null): Cell =>
  s === null ? null : s.min === s.max ? s.min : `${formatNumber(s.min)}–${formatNumber(s.max)}`;

/** A number for display: a whole or large one with no decimals, a medium one with two, a small one with three significant digits. */
export function formatNumber(v: number): string {
  const a = Math.abs(v);
  if (Number.isInteger(v) || a >= 100) return v.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (a >= 1) return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return a === 0 ? '0' : Number(v.toPrecision(3)).toString();
}

/** A cell's text for display. */
export const cellText = (c: Cell): string => (c === null || c === '' ? '—' : typeof c === 'number' ? formatNumber(c) : c);

/** A technology name for display: a source, or a sector · carrier. */
function techLabel(t: RunTechnology): string {
  if (t.group === 'endUse' && t.carrier) return `${t.label} · ${he.plan.carriers[t.carrier]}`;
  return t.label;
}

/** Builds the table of a section (technologies: filtered by group; per-year tables: every `yearStep` years). */
export function paramTable(p: RunParameters, section: ParamSection, group: TechGroup = 'all', yearStep = 1): ParamTable {
  const t = he.optimize.params;
  switch (section) {
    case 'system': {
      const s = p.system;
      const ys = s.years;
      const k = t.system;
      return {
        head: [t.key, t.value],
        rows: [
          [k.modelId, s.modelId],
          [k.runMode, he.optimize.modes[s.runMode]?.label ?? s.runMode],
          [k.region, s.region],
          [k.years, `${ys[0]}–${ys[ys.length - 1]}`],
          [k.timeslices, Object.entries(s.timeslices).map(([ts, f]) => `${ts} ${Math.round(f * 100)}%`).join(', ')],
          [k.discountRate, `${+(s.discountRate * 100).toFixed(2)}%`],
          [k.reserveMargin, s.reserveMargin],
          [k.carbonPrice, carbonText(s)],
          // The emissions target and the removal price are listed only when the run has a target
          ...(s.emissionTarget != null ? [[k.emissionTarget, `${+(s.emissionTarget * 100).toFixed(1)}%`] as Cell[]] : []),
          ...(s.cdrPrice ? [[k.cdrPrice, pathText(s.cdrPrice)] as Cell[]] : []),
          // The natural-gas limits are listed only when the run has them
          ...(s.gasAnnualMax != null ? [[k.gasAnnualMax, s.gasAnnualMax] as Cell[]] : []),
          ...(s.gasTotalMax != null ? [[k.gasTotalMax, s.gasTotalMax] as Cell[]] : []),
          [k.technologies, s.technologies],
          [k.commodities, s.commodities],
        ],
      };
    }
    case 'carbon': {
      // A run from before the price became a path has one number for all years
      const ys = p.system.years;
      if (!p.system.carbonPrice) return { head: [t.key, t.value], rows: [[t.carbonRow, p.system.emissionPenalty ?? 0]] };
      const keep = yearIndices(ys, yearStep);
      const prices = p.system.carbonPrice;
      const cdr = p.system.cdrPrice;
      return {
        head: [t.carbonHead, ...keep.map((i) => String(ys[i]))],
        rows: [[t.carbonRow, ...keep.map((i) => prices[i] ?? null)], ...(cdr ? [[t.cdrRow, ...keep.map((i) => cdr[i] ?? null)]] : [])],
      };
    }
    case 'demand': {
      const ys = p.system.years;
      const keep = yearIndices(ys, yearStep);
      const total = keep.map((i) => p.demand.reduce((a, d) => a + d.values[i]!, 0));
      return {
        head: [t.demandHead, ...keep.map((i) => String(ys[i]))],
        rows: [...p.demand.map((d) => [d.label, ...keep.map((i) => d.values[i] ?? null)]), [t.total, ...total]],
        rowIcons: [...p.demand.map((d): RowIcon => ({ kind: 'sector', key: d.sector ?? null })), { kind: 'total', key: null }],
      };
    }
    case 'technologies': {
      const c = t.tech;
      const shown = p.technologies.filter((x) => group === 'all' || x.group === group);
      // A fuel import / blend technology is drawn with its fuel's source icon (the fuels table knows each commodity's source)
      const fuelSource = new Map(p.fuels.map((f) => [f.commodity, f.source]));
      const rowIcons = shown.map((x): RowIcon => {
        if (x.group === 'supply' || x.source) return { kind: 'source', key: x.source ?? null };
        if (x.group === 'endUse') return { kind: 'sector', key: x.sector ?? null };
        return { kind: 'source', key: fuelSource.get(x.id.split('_').slice(1).join('_')) ?? null };
      });
      const rows = shown.map((x) => [
          techLabel(x),
          x.id,
          t.groups[x.group] ?? x.group,
          Object.entries(x.inputs)
            .map(([k, v]) => `${k} ×${formatNumber(v)}`)
            .join(', '),
          x.outputs.join(', '),
          x.capex,
          x.opexFixed,
          x.opexVariable,
          x.operatingLife,
          x.capacityFactor,
          x.reserveCredit,
          x.residualCapacity,
          span(x.capacityMax),
          span(x.capacityMin),
          span(x.activityMin),
          span(x.activityMax),
          x.firstBuildYear === null ? null : String(x.firstBuildYear),
          span(x.buildMax ?? null),
          x.emission,
        ]);
      return {
        rowIcons,
        head: [
          c.label,
          c.id,
          c.group,
          c.inputs,
          c.outputs,
          c.capex,
          c.opexFixed,
          c.opexVariable,
          c.operatingLife,
          c.capacityFactor,
          c.reserveCredit,
          c.residualCapacity,
          c.capacityMax,
          c.capacityMin,
          c.activityMin,
          c.activityMax,
          c.firstBuildYear,
          c.buildMax,
          c.emission,
        ],
        rows,
      };
    }
    case 'fuels': {
      const f = t.fuel;
      return {
        head: [f.label, f.commodity, f.price, f.earliestYear],
        rowIcons: p.fuels.map((x): RowIcon => ({ kind: 'source', key: x.source })),
        rows: p.fuels.map((x) => [
          x.label,
          x.commodity,
          // A price that changes over the years shows "base year → horizon" (older runs have no `priceEnd`)
          x.priceEnd == null ? x.price : `${formatNumber(x.price)} → ${formatNumber(x.priceEnd)}`,
          x.earliestYear === null ? null : String(x.earliestYear),
        ]),
      };
    }
  }
}
