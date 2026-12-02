import { ActionIcon, Button, Divider, Group, NumberInput, SimpleGrid, Slider, Stack, Text } from '@mantine/core';
import { he } from '../../i18n/he';
import { clamp } from '../../model/math';
import { fromGW, fromPct, toGW, toPct } from '../../model/units';
import type { CapacityPoint, SupplySource } from '../../schema';
import { usePriorityStore, useScoreOf } from '../../store/priorityStore';
import { numOr } from './inputs';

interface Props {
  source: SupplySource;
  color: string;
  minYear: number;
  maxYear: number;
  onChange: (patch: Partial<SupplySource>) => void;
}

/** הטווח של סליידר נקודת עוגן (GW). */
const MAX_GW = 60;

/** המרות התצוגה של הנתונים הכלכליים: $/W ↔ $/kW, $/J ↔ $/MWh, kg/J ↔ g/kWh. */
const PER_KW = 1e3;
const J_PER_MWH = 3.6e9;
const G_PER_KWH = 3.6e9;

const byYear = (points: CapacityPoint[]) => [...points].sort((a, b) => a.year - b.year);

/** השנה הפנויה הראשונה מ-from (ואם אין, אחורה ממנה) בטווח, או null כשכל השנים תפוסות. */
function freeYear(taken: Set<number>, from: number, minYear: number, maxYear: number): number | null {
  for (let y = from; y <= maxYear; y++) if (!taken.has(y)) return y;
  for (let y = from - 1; y >= minYear; y--) if (!taken.has(y)) return y;
  return null;
}

/** The trilemma axes in the order of the priority table's columns. */
const SCORE_AXES = ['sustainability', 'affordability', 'security'] as const;

/**
 * The channel's parameters behind its ⚙ gear: anchor points, CF, credit, cap, retire year, start years, economics, and
 * the trilemma scores and feasibility (the same values the priority table edits).
 */
export function SourceDetails({ source, color, minYear, maxYear, onChange }: Props) {
  const t = he.supply;
  const score = useScoreOf()(source.key);
  const setScore = usePriorityStore((s) => s.setScore);
  const anchors = source.capacity;
  // בזמן הקלדת שנה הסדר לא משתנה (כדי שהשדה לא יקפוץ לשורה אחרת); ממיינים כשיוצאים מהשדה.
  const setAnchors = (capacity: CapacityPoint[]) => onChange({ capacity });
  const sortAnchors = () => {
    const sorted = byYear(anchors);
    if (sorted.some((p, i) => p !== anchors[i])) setAnchors(sorted);
  };

  const last = anchors.reduce<CapacityPoint | undefined>((a, p) => (!a || p.year > a.year ? p : a), undefined);
  const nextYear = freeYear(
    new Set(anchors.map((p) => p.year)),
    clamp((last?.year ?? minYear) + 5, minYear, maxYear),
    minYear,
    maxYear,
  );
  const addAnchor = () => {
    if (nextYear !== null) setAnchors(byYear([...anchors, { year: nextYear, power: last?.power ?? 0 }]));
  };

  /** שדה כלכלי: מוצג ביחידת התצוגה (ערך SI × scale), ונשמר ב-SI. ריק = לא מוגדר. */
  const econ = (
    field:
      | 'capitalCost'
      | 'fixedCost'
      | 'variableCost'
      | 'operatingLife'
      | 'efficiency'
      | 'emissionFactor'
      | 'earliestYear'
      | 'realisticYear',
    label: string,
    scale: number,
    step: number,
  ) => {
    const v = source[field];
    const integer = field === 'operatingLife' || field === 'earliestYear' || field === 'realisticYear';
    return (
      <NumberInput
        key={field}
        size="xs"
        label={label}
        min={0}
        step={step}
        decimalScale={integer ? 0 : 3}
        value={v === undefined ? '' : Number((v * scale).toPrecision(6))}
        onChange={(x) =>
          onChange({ [field]: typeof x === 'number' ? (integer ? Math.round(x) : Math.max(0, x) / scale) : undefined })
        }
      />
    );
  };

  return (
    <Stack gap="xs" py="xs">
      <Text size="xs" fw={500}>
        {t.anchors}
      </Text>
      {anchors.map((a, i) => (
        <Group key={i} gap="xs" wrap="nowrap" align="center">
          <NumberInput
            size="xs"
            w={76}
            aria-label={t.year}
            min={minYear}
            max={maxYear}
            value={a.year}
            onChange={(v) =>
              setAnchors(
                anchors.map((p, j) =>
                  j === i ? { ...p, year: Math.round(clamp(numOr(v, p.year), minYear, maxYear)) } : p,
                ),
              )
            }
            onBlur={sortAnchors}
          />
          <Slider
            style={{ flex: 1 }}
            thumbLabel={`${source.label} ${a.year} GW`}
            min={0}
            max={MAX_GW}
            step={0.1}
            value={toGW(a.power)}
            color={color}
            label={(v) => `${v} GW`}
            onChange={(gw) => setAnchors(anchors.map((p, j) => (j === i ? { ...p, power: fromGW(gw) } : p)))}
          />
          <Text size="xs" w={52} ta="end" style={{ direction: 'ltr' }}>
            {toGW(a.power).toFixed(1)} GW
          </Text>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label={t.removeAnchor}
            disabled={anchors.length <= 1}
            onClick={() => setAnchors(anchors.filter((_, j) => j !== i))}
          >
            ✕
          </ActionIcon>
        </Group>
      ))}
      <Button
        size="compact-xs"
        variant="light"
        onClick={addAnchor}
        disabled={nextYear === null}
        style={{ alignSelf: 'flex-start' }}
      >
        + {t.addAnchor}
      </Button>
      <Group grow gap="xs">
        <NumberInput
          size="xs"
          label={t.capacityFactor}
          min={0}
          max={1}
          step={0.01}
          decimalScale={2}
          value={source.capacityFactor}
          onChange={(v) => onChange({ capacityFactor: clamp(numOr(v, source.capacityFactor), 0, 1) })}
        />
        <NumberInput
          size="xs"
          label={t.capacityCredit}
          min={0}
          max={1}
          step={0.05}
          decimalScale={2}
          value={source.capacityCredit}
          onChange={(v) => onChange({ capacityCredit: clamp(numOr(v, source.capacityCredit), 0, 1) })}
        />
      </Group>
      <NumberInput
        size="xs"
        label={t.maxGW}
        placeholder={t.noCap}
        min={0}
        step={0.5}
        decimalScale={2}
        value={source.maxPower === undefined ? '' : toGW(source.maxPower)}
        onChange={(v) => onChange({ maxPower: typeof v === 'number' ? fromGW(Math.max(0, v)) : undefined })}
      />
      <NumberInput
        size="xs"
        label={t.retireYear}
        min={minYear}
        max={2100}
        allowDecimal={false}
        value={source.retireYear ?? ''}
        onChange={(v) => onChange({ retireYear: typeof v === 'number' ? Math.round(v) : undefined })}
      />
      <Divider label={t.economics} labelPosition="right" mt={4} />
      <SimpleGrid cols={2} spacing="xs" verticalSpacing={4}>
        {econ('capitalCost', t.capitalCost, PER_KW, 10)}
        {econ('fixedCost', t.fixedCost, PER_KW, 1)}
        {econ('variableCost', t.variableCost, J_PER_MWH, 1)}
        {econ('operatingLife', t.operatingLife, 1, 1)}
        {source.inputFuel !== undefined && econ('efficiency', t.efficiency, 100, 1)}
        {econ('emissionFactor', t.emissionFactor, G_PER_KWH, 1)}
        {econ('earliestYear', t.earliestYear, 1, 1)}
        {econ('realisticYear', t.realisticYear, 1, 1)}
      </SimpleGrid>
      {source.inputFuel && (
        <Text size="xs" c="dimmed">
          {t.inputFuel(source.inputFuel)}
        </Text>
      )}
      <Divider label={t.trilemma} labelPosition="right" mt={4} />
      <SimpleGrid cols={2} spacing="xs" verticalSpacing={4}>
        {SCORE_AXES.map((a) => (
          <NumberInput
            key={a}
            size="xs"
            label={he.priority.col[a]}
            min={0}
            max={10}
            step={0.5}
            decimalScale={1}
            clampBehavior="strict"
            value={score[a]}
            onChange={(v) => typeof v === 'number' && setScore(source.key, { [a]: v })}
          />
        ))}
        <NumberInput
          size="xs"
          label={he.priority.col.feasibility}
          min={0}
          max={100}
          step={5}
          decimalScale={0}
          clampBehavior="strict"
          value={Math.round(toPct(score.feasibility))}
          onChange={(v) => typeof v === 'number' && setScore(source.key, { feasibility: fromPct(v) })}
        />
      </SimpleGrid>
    </Stack>
  );
}
