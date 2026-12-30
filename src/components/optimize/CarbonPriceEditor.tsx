import { Box, Button, Group, Stack, Text } from '@mantine/core';
import { useEffect, useMemo, useState } from 'react';
import { he } from '../../i18n/he';
import {
  anchorYears,
  carbonSummary,
  cdrPriceAt,
  isNoCarbon,
  pathFromShape,
  samePath,
  setAnchorPrice,
  type CarbonShape,
  type CarbonShapeKind,
} from '../../model/carbonShape';
import { carbonPriceAt, flatCarbon, type CarbonPath } from '../../model/lcoe';
import { fromUsdPerTonne, toUsdPerTonne } from '../../model/units';
import { useDemandStore } from '../../store/demandStore';
import { sampleSystem } from '../../data/lcoeSystem';
import { fmt } from '../../utils/format';
import { DraftNumber } from './DraftNumber';
import classes from './CarbonPriceEditor.module.css';

const NO_PATH: CarbonPath = { points: [] };
/** The most a carbon price field takes ($/t): the break-even search stops at $1000/t. */
const MAX_USD_PER_TONNE = 1000;
/** What the editor edits: the carbon price (may be none), or the price of carbon removal (never none, see `cdrPriceAt`). */
export type PriceVariant = 'carbon' | 'cdr';
/** The editor's modes: the generating shapes, and custom anchor points. */
type EditorKind = CarbonShapeKind | 'custom';
/** The shape pills in order, each with its own colour. */
const SHAPES: { kind: EditorKind; color: string }[] = [
  { kind: 'none', color: 'gray' },
  { kind: 'flat', color: 'blue' },
  { kind: 'ramp', color: 'cyan' },
  { kind: 'linear', color: 'teal' },
  { kind: 'percent', color: 'grape' },
  { kind: 'custom', color: 'orange' },
];

/** The fields the shapes are generated from, in display units ($/t, %). */
interface Fields {
  startYear: number;
  price: number;
  perYear: number;
  rate: number;
  endYear: number;
  endPrice: number;
  cap: number | undefined;
}

const FIELD_DEFAULTS = (baseYear: number, horizon: number): Record<'flat' | 'ramp' | 'linear' | 'percent', Partial<Fields>> => ({
  flat: { startYear: baseYear, price: 50 },
  ramp: { startYear: 2030, price: 25, endYear: horizon, endPrice: 150 },
  linear: { startYear: 2030, price: 25, perYear: 6.25 },
  percent: { startYear: 2030, price: 25, rate: 8 },
});

/** The shape the fields describe (SI). `custom` and `none` have no fields. */
function shapeOf(kind: EditorKind, f: Fields, baseYear: number): CarbonShape {
  const price = fromUsdPerTonne(f.price);
  const cap = f.cap === undefined ? undefined : fromUsdPerTonne(f.cap);
  switch (kind) {
    case 'flat':
      return { kind, startYear: f.startYear, price };
    case 'ramp':
      return { kind, startYear: f.startYear, price, endYear: f.endYear, endPrice: fromUsdPerTonne(f.endPrice), fromYear: baseYear };
    case 'linear':
      return { kind, startYear: f.startYear, price, perYear: fromUsdPerTonne(f.perYear), cap };
    case 'percent':
      return { kind, startYear: f.startYear, price, rate: f.rate / 100, cap };
    default:
      return { kind: 'none' };
  }
}

/** Which editor a stored path belongs to: none, flat, or (anything else) custom points; a removal price is never "none". */
function detectKind(path: CarbonPath, variant: PriceVariant): EditorKind {
  const s = carbonSummary(path);
  if (s.kind === 'none') return variant === 'cdr' ? 'flat' : 'none';
  return s.kind === 'varying' ? 'custom' : s.kind;
}

/** A small line chart of the path through the model years (an inline SVG, drawn left to right like a year axis). */
function CarbonPricePreview({ path, from, to, priceAt, color }: { path: CarbonPath; from: number; to: number; priceAt: (path: CarbonPath, year: number) => number; color: string }) {
  const t = he.assumptions.system;
  const years = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const prices = years.map((y) => toUsdPerTonne(priceAt(path, y)));
  const top = Math.max(10, ...prices);
  const W = 250;
  const H = 64;
  const pad = { l: 6, r: 6, t: 8, b: 16 };
  const x = (y: number) => pad.l + ((y - from) / Math.max(1, to - from)) * (W - pad.l - pad.r);
  const yv = (v: number) => H - pad.b - (v / top) * (H - pad.t - pad.b);
  const d = years.map((y, i) => `${i === 0 ? 'M' : 'L'}${x(y).toFixed(1)} ${yv(prices[i]!).toFixed(1)}`).join(' ');
  const last = path.points[path.points.length - 1];
  return (
    <Box w={W} maw="100%" style={{ flexShrink: 0 }}>
      <svg
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={t.previewLabel(from, to, `$${fmt(top, 0)}/t`)}
        style={{ display: 'block', maxWidth: '100%', direction: 'ltr' }}
      >
        <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} stroke="var(--grid-line)" />
        <path d={d} fill="none" stroke={color} strokeWidth={2} />
        <text x={pad.l} y={H - 3} fontSize={10} fill="var(--mantine-color-dimmed)">
          {from}
        </text>
        <text x={W - pad.r} y={H - 3} fontSize={10} textAnchor="end" fill="var(--mantine-color-dimmed)">
          {to}
        </text>
        <text x={pad.l} y={9} fontSize={10} fill="var(--mantine-color-dimmed)">
          ${fmt(top, 0)}/t
        </text>
      </svg>
      {last && last.year < to && (
        <Text size="xs" c="dimmed">
          {t.heldFlat(last.year)}
        </Text>
      )}
    </Box>
  );
}

/**
 * A price path as an editable path (docs/OPTIMISE-ASSUMPTIONS-PLAN.md, 4.2): a shape (none, flat, a ramp between two years, a yearly rise or yearly-% rise
 * with an optional cap, or custom anchor points) that generates the points the store keeps, a preview of the path and the
 * sample presets. The points are what is saved and sent; the shape fields are only a way to write them. Used for the
 * carbon price (`variant` "carbon") and for the price of carbon removal ("cdr": no "none" shape, shown as the sample
 * flat price while nothing is overridden, and held at its first price before its first point).
 */
export function CarbonPriceEditor({
  value,
  onChange,
  variant = 'carbon',
}: {
  /** The stored path; undefined = the sample (no carbon price, or the sample removal price). */
  value: CarbonPath | undefined;
  /** Called with the new path; undefined is never passed (a path equal to the sample is dropped by the store). */
  onChange: (path: CarbonPath) => void;
  variant?: PriceVariant;
}) {
  const t = he.assumptions.system;
  const baseYear = useDemandStore((s) => s.scenario.baseYear);
  const horizon = useDemandStore((s) => s.scenario.horizonYear);
  const cdr = variant === 'cdr';
  const priceAt = cdr ? cdrPriceAt : carbonPriceAt;
  const shapes = cdr ? SHAPES.filter((x) => x.kind !== 'none') : SHAPES;
  const path = value ?? (cdr ? flatCarbon(sampleSystem.cdrPrice, baseYear) : NO_PATH);
  const setCarbonPrice = onChange;
  const [kind, setKind] = useState<EditorKind>(() => detectKind(path, variant));
  const [fields, setFields] = useState<Fields>({
    startYear: 2030,
    price: 25,
    perYear: 6.25,
    rate: 8,
    endYear: horizon,
    endPrice: 150,
    cap: undefined,
    ...FIELD_DEFAULTS(baseYear, horizon).flat,
    ...(cdr ? { price: toUsdPerTonne(sampleSystem.cdrPrice), endPrice: 2 * toUsdPerTonne(sampleSystem.cdrPrice) } : {}),
  });

  /** The path the current shape and fields would write; the editor follows the store when it differs (a reset). */
  const expected = useMemo(() => (kind === 'custom' ? null : pathFromShape(shapeOf(kind, fields, baseYear), horizon)), [kind, fields, horizon, baseYear]);
  useEffect(() => {
    if (!expected) return;
    const norm = (p: CarbonPath) => (!cdr && isNoCarbon(p) ? NO_PATH : p);
    if (!samePath(norm(expected), norm(path))) setKind(detectKind(path, variant));
  }, [expected, path, cdr, variant]);

  const write = (k: EditorKind, f: Fields) => setCarbonPrice(k === 'custom' ? path : pathFromShape(shapeOf(k, f, baseYear), horizon));
  const pick = (k: EditorKind) => {
    const defaults = k === 'flat' || k === 'ramp' || k === 'linear' || k === 'percent' ? FIELD_DEFAULTS(baseYear, horizon)[k] : {};
    // The removal price starts from the sample price (a ramp ends at twice it), not from a carbon-price default
    const sample = toUsdPerTonne(sampleSystem.cdrPrice);
    const f = {
      ...fields,
      ...defaults,
      ...(cdr && 'price' in defaults ? { price: sample } : {}),
      ...(cdr && 'endPrice' in defaults ? { endPrice: 2 * sample } : {}),
    };
    setKind(k);
    setFields(f);
    if (k !== 'custom') write(k, f);
  };
  const edit = (patch: Partial<Fields>) => {
    const f = { ...fields, ...patch };
    // A ramp's end year stays after its start year
    if (patch.startYear !== undefined && f.endYear <= f.startYear) f.endYear = f.startYear + 1;
    setFields(f);
    write(kind, f);
  };
  const anchors = useMemo(() => anchorYears(baseYear, horizon), [baseYear, horizon]);
  const usd = (name: string, value: number | undefined, key: 'price' | 'endPrice' | 'perYear' | 'cap', opts?: { allowEmpty?: boolean; placeholder?: string }) => (
    <DraftNumber
      label={name}
      value={value}
      onValue={(v) => edit({ [key]: v } as Partial<Fields>)}
      min={0}
      max={MAX_USD_PER_TONNE}
      step={5}
      decimals={2}
      w={key === 'cap' ? 110 : 84}
      allowEmpty={opts?.allowEmpty}
      placeholder={opts?.placeholder}
      suffix=" $/t"
    />
  );

  return (
    <Stack gap={6}>
      <Group gap="xs" align="center" wrap="wrap">
        <Group gap={4} wrap="wrap" role="radiogroup" aria-label={t.shapeLabel}>
          {shapes.map(({ kind: k, color }) => (
            <Button
              key={k}
              size="compact-xs"
              radius="xl"
              color={color}
              className={classes.shape}
              variant={kind === k ? 'filled' : 'light'}
              role="radio"
              aria-checked={kind === k}
              onClick={() => pick(k)}
            >
              {t.shapes[k]}
            </Button>
          ))}
        </Group>
      </Group>
      <Stack gap={4}>
        {kind === 'none' && (
          <Text size="xs" c="dimmed">
            {t.noCarbon}
          </Text>
        )}
        {kind !== 'none' && kind !== 'custom' && (
          <Group gap="xs" align="flex-end" wrap="wrap">
            <DraftNumber
              label={t.startYear}
              value={fields.startYear}
              onValue={(v) => v !== undefined && edit({ startYear: Math.round(v) })}
              min={2000}
              max={2100}
              decimals={0}
              w={64}
            />
            {usd(t.price, fields.price, 'price')}
            {kind === 'ramp' && (
              <DraftNumber
                label={t.endYear}
                value={fields.endYear}
                onValue={(v) => v !== undefined && edit({ endYear: Math.round(v) })}
                min={fields.startYear + 1}
                max={2100}
                decimals={0}
                w={64}
              />
            )}
            {kind === 'ramp' && usd(t.endPrice, fields.endPrice, 'endPrice')}
            {kind === 'linear' && usd(t.perYear, fields.perYear, 'perYear')}
            {kind === 'percent' && (
              <DraftNumber label={t.rate} value={fields.rate} onValue={(v) => v !== undefined && edit({ rate: v })} min={0} max={50} step={1} w={72} suffix=" %" />
            )}
            {kind !== 'flat' && kind !== 'ramp' && usd(t.cap, fields.cap, 'cap', { allowEmpty: true, placeholder: t.capHint })}
          </Group>
        )}
        {kind === 'custom' && (
          <>
            <Text size="xs" c="dimmed">
              {t.anchors}
            </Text>
            <Group gap="xs" wrap="wrap">
              {anchors.map((y) => (
                <DraftNumber
                  key={y}
                  label={String(y)}
                  value={Number(toUsdPerTonne(priceAt(path, y)).toPrecision(6))}
                  onValue={(v) => v !== undefined && setCarbonPrice(setAnchorPrice(path, anchors, y, fromUsdPerTonne(v), priceAt))}
                  min={0}
                  max={MAX_USD_PER_TONNE}
                  step={5}
                  decimals={2}
                  w={72}
                />
              ))}
            </Group>
          </>
        )}
      </Stack>
      <CarbonPricePreview path={path} from={baseYear} to={horizon} priceAt={priceAt} color={cdr ? 'var(--mantine-color-teal-6)' : 'var(--mantine-color-blue-6)'} />
    </Stack>
  );
}
