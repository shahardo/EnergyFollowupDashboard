import { Group, NumberInput, SimpleGrid, Slider, Stack, Text } from '@mantine/core';
import { he } from '../../i18n/he';
import { clamp } from '../../model/math';
import { computeLandUse, landTotalAt } from '../../model/landUse';
import { isFuelRuleKey } from '../../model/rules';
import { interpolateCapacity, setAnchorSmooth } from '../../model/supply';
import { fromDunamPerMW, fromGW, fromPct, toDunamPerMW, toGW, toKm2, toPct } from '../../model/units';
import { ECONOMICS_LIMITS, type SupplySource } from '../../schema';
import { usePriorityStore, useScoreOf } from '../../store/priorityStore';
import { useSupplyStore } from '../../store/supplyStore';
import { useLcoe } from '../../store/useLcoe';
import { useSeries } from '../../store/useSeries';
import { fmt } from '../../utils/format';
import { SourceStatus } from '../optimize/SourceStatus';
import { numOr } from './inputs';
import { ParamTabs } from './ParamTabs';
import { RuleEditor } from './RuleEditor';

interface Props {
  source: SupplySource;
  color: string;
  minYear: number;
  maxYear: number;
  onChange: (patch: Partial<SupplySource>) => void;
}

/** The range of an anchor-point slider (GW). */
const MAX_GW = 60;

/** Display conversions of the economic data: $/W ↔ $/kW, $/J ↔ $/MWh, kg/J ↔ g/kWh. */
const PER_KW = 1e3;
const J_PER_MWH = 3.6e9;
const G_PER_KWH = 3.6e9;

/** The anchor-point years the panel offers: the base year and every 5 years up to the horizon (2025, 30, … 50). */
const ANCHOR_STEP_YEARS = 5;

/** The trilemma axes in the order of the priority table's columns. */
const SCORE_AXES = ['sustainability', 'affordability', 'security'] as const;

/**
 * The channel's parameters in the panel behind its three-dots button, in tabs: the capacity track (a build-out rule, or the
 * installed-capacity anchor points; `RuleEditor`), model
 * parameters (CF, credit, cap, retire / start years), economics (also for OSeMOSYS), and the trilemma scores and
 * feasibility (the same values the priority table edits).
 */
export function SourceDetails({ source, color, minYear, maxYear, onChange }: Props) {
  const t = he.supply;
  const score = useScoreOf()(source.key);
  const setScore = usePriorityStore((s) => s.setScore);
  const totals = useSeries().totals;
  const { byKey, baseYear } = useLcoe();
  const lcoeRow = byKey.get(source.key);
  const setRule = useSupplyStore((s) => s.setRule);
  const attachRule = useSupplyStore((s) => s.attachRule);
  const detachRule = useSupplyStore((s) => s.detachRule);
  const anchors = source.capacity;
  const horizon = Math.max(maxYear, minYear);
  const landAtHorizon = landTotalAt(
    { id: '', name: '', fillPriority: [], sources: [source] },
    computeLandUse({ id: '', name: '', fillPriority: [], sources: [source] }, [minYear, horizon]),
    horizon,
  ).total;
  const anchorYears = Array.from(
    { length: Math.floor((maxYear - minYear) / ANCHOR_STEP_YEARS) + 1 },
    (_, i) => minYear + i * ANCHOR_STEP_YEARS,
  );

  /** An economic field: shown in the display unit (SI value × scale) and stored in SI. Empty = not set. */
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
    // The schema's lower limits (a life of 0 years or an efficiency of 0 would not load again).
    const lower = field === 'operatingLife' || field === 'efficiency' ? ECONOMICS_LIMITS[field].min : 0;
    return (
      <NumberInput
        key={field}
        size="xs"
        label={label}
        min={lower * scale}
        step={step}
        decimalScale={integer ? 0 : 3}
        value={v === undefined ? '' : Number((v * scale).toPrecision(6))}
        onChange={(x) =>
          onChange({
            [field]: typeof x === 'number' ? (integer ? Math.max(lower, Math.round(x)) : Math.max(lower, x / scale)) : undefined,
          })
        }
      />
    );
  };

  const anchorsTab = (
    <Stack gap="xs">
      <Text size="xs" fw={500}>
        {t.anchors}
      </Text>
      <Text size="xs" c="dimmed">
        {t.anchorsNote}
      </Text>
      {anchorYears.map((year) => {
        const power = interpolateCapacity(anchors, year);
        const isAnchor = anchors.some((p) => p.year === year);
        return (
          <Group key={year} gap="xs" wrap="nowrap" align="center">
            <Text size="xs" fw={500} w={40} style={{ direction: 'ltr', fontVariantNumeric: 'tabular-nums' }}>
              {year}
            </Text>
            <Slider
              style={{ flex: 1 }}
              thumbLabel={`${source.label} ${year} GW`}
              min={0}
              max={MAX_GW}
              step={0.1}
              value={Math.min(MAX_GW, toGW(power))}
              color={color}
              label={(v) => `${v} GW`}
              onChange={(gw) => onChange({ capacity: setAnchorSmooth(anchors, anchorYears, year, fromGW(gw)) })}
            />
            <Text
              size="xs"
              w={52}
              ta="end"
              c={isAnchor ? undefined : 'dimmed'}
              style={{ direction: 'ltr', fontVariantNumeric: 'tabular-nums' }}
            >
              {toGW(power).toFixed(1)} GW
            </Text>
          </Group>
        );
      })}
    </Stack>
  );

  const modelTab = (
    <Stack gap="xs">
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
        label={t.maxBuildRate}
        placeholder={t.noRate}
        min={0}
        step={0.1}
        decimalScale={2}
        value={source.maxBuildRate === undefined ? '' : toGW(source.maxBuildRate)}
        onChange={(v) => onChange({ maxBuildRate: typeof v === 'number' ? fromGW(Math.max(0, v)) : undefined })}
      />
      <SimpleGrid cols={3} spacing="xs" verticalSpacing={4}>
        <NumberInput
          size="xs"
          label={t.retireYear}
          min={minYear}
          max={2100}
          allowDecimal={false}
          value={source.retireYear ?? ''}
          onChange={(v) => onChange({ retireYear: typeof v === 'number' ? Math.round(v) : undefined })}
        />
        {econ('earliestYear', t.earliestYear, 1, 1)}
        {econ('realisticYear', t.realisticYear, 1, 1)}
      </SimpleGrid>
      <SimpleGrid cols={2} spacing="xs" verticalSpacing={4}>
        <NumberInput
          size="xs"
          label={t.landUse}
          min={0}
          step={1}
          decimalScale={2}
          value={source.landUse === undefined ? '' : Number(toDunamPerMW(source.landUse).toPrecision(6))}
          onChange={(v) => onChange({ landUse: typeof v === 'number' ? fromDunamPerMW(Math.max(0, v)) : undefined })}
        />
        <NumberInput
          size="xs"
          label={t.landUseImprovement}
          min={0}
          max={100}
          step={0.5}
          decimalScale={1}
          clampBehavior="strict"
          value={source.landUseImprovement === undefined ? '' : Number(toPct(source.landUseImprovement).toPrecision(6))}
          onChange={(v) => onChange({ landUseImprovement: typeof v === 'number' ? fromPct(v) : undefined })}
        />
      </SimpleGrid>
      {source.landUse !== undefined && (
        <Text size="xs" c="dimmed">
          {t.landUseNote(horizon, toKm2(landAtHorizon).toFixed(landAtHorizon < 1e7 ? 1 : 0))}
        </Text>
      )}
    </Stack>
  );

  const economicsTab = (
    <Stack gap="xs">
      <Text size="xs" c="dimmed">
        {t.economics}
      </Text>
      <SimpleGrid cols={2} spacing="xs" verticalSpacing={4}>
        {econ('capitalCost', t.capitalCost, PER_KW, 10)}
        {econ('fixedCost', t.fixedCost, PER_KW, 1)}
        {econ('variableCost', t.variableCost, J_PER_MWH, 1)}
        {econ('operatingLife', t.operatingLife, 1, 1)}
        {source.inputFuel !== undefined && econ('efficiency', t.efficiency, 100, 1)}
        {econ('emissionFactor', t.emissionFactor, G_PER_KWH, 1)}
      </SimpleGrid>
      {source.inputFuel && (
        <Text size="xs" c="dimmed">
          {t.inputFuel(source.inputFuel)}
        </Text>
      )}
    </Stack>
  );

  const trilemmaTab = (
    <Stack gap="xs">
      <Text size="xs" c="dimmed">
        {t.trilemma}
      </Text>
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

  // One line of facts above the tabs: LCOE and running cost at the system assumptions, capacity credit, status chips.
  const facts = he.assumptions;
  const header = lcoeRow && (
    <Group gap="xs" mb={6} wrap="wrap" align="center">
      <Text size="xs" fw={500} style={{ direction: 'ltr' }}>
        {lcoeRow.lcoe === undefined
          ? '—'
          : facts.gearHeader(
              fmt(lcoeRow.lcoe, 0),
              lcoeRow.running === undefined ? '—' : fmt(lcoeRow.running, 0),
              `${fmt(toPct(source.capacityCredit), 0)}%`,
            )}
      </Text>
      <SourceStatus source={source} baseYear={baseYear} />
    </Group>
  );

  return (
    <>
      {header}
      <ParamTabs
        tabs={[
          {
            value: 'anchors',
            label: t.tabs.anchors,
            // A fuel band's rule is a share of the fuel demand (set in the fuels section), not a capacity.
            content: isFuelRuleKey(source.key) ? (
              anchorsTab
            ) : (
              <RuleEditor
                source={source}
                points={anchorsTab}
                onRule={(patch) => setRule(source.key, patch, totals)}
                onAttach={() => attachRule(source.key, totals)}
                onDetach={() => detachRule(source.key)}
              />
            ),
          },
          { value: 'model', label: t.tabs.model, content: modelTab },
          { value: 'economics', label: t.tabs.economics, content: economicsTab },
          { value: 'trilemma', label: t.tabs.trilemma, content: trilemmaTab },
        ]}
      />
    </>
  );
}
