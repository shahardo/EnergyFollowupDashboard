import { useMemo } from 'react';
import { NumberInput, Stack, Text } from '@mantine/core';
import { supplyPresets } from '../../data/baseline';
import { scenarioYears } from '../../data/scenarioPlan';
import { he } from '../../i18n/he';
import { fuelBandOf } from '../../model/rules';
import { centeredRange } from '../../model/sliderRange';
import { GAS_DIRECT_KEY } from '../../model/scenarioPlan';
import { toTWh } from '../../model/units';
import { useDemandStore } from '../../store/demandStore';
import { useSupplyStore, type FuelBandKey } from '../../store/supplyStore';
import { useModeSupply } from '../../store/usePlanSeries';
import { fmt } from '../../utils/format';
import { colorFor, sourceColors } from '../charts/palette';
import { CenteredSlider, useSingleGear } from '../controls/CenteredSlider';
import { DisclosureHandle } from '../controls/Disclosure';
import { HalfRow, SummaryRow } from '../controls/GroupCell';

/** The two fuel bands with a share rule. */
const SHARE_BANDS: FuelBandKey[] = ['importClean', 'hydrogenImport'];

interface Props {
  /** The panel's shared gear (one open ⋯ panel per list), see `useSingleGear`. */
  gear: ReturnType<typeof useSingleGear>;
}

/** The final-use fuel bands of the supply panel: fuel mix shares, and the residual fuel and direct-gas rows. */
export function FuelRows({ gear }: Props) {
  const scenario = useSupplyStore((s) => s.scenario);
  const setFuelBand = useSupplyStore((s) => s.setFuelBand);
  const active = useSupplyStore((s) => s.active);
  const demandPreset = useSupplyStore((s) => s.demandPreset);
  const horizonYear = useDemandStore((s) => s.scenario.horizonYear);
  const { plan } = useModeSupply();
  const t = he.scenarioPlan;
  const c = he.plan.carriers;
  // The bands the sliders show: share at the scenario's horizon and start year, read from the fuel sources' rules.
  const bands = useMemo(() => {
    const { horizonYear: end } = scenarioYears(scenario);
    const of = (sources: typeof scenario.sources) =>
      Object.fromEntries(
        SHARE_BANDS.map((key) => {
          const rule = sources.find((s) => s.key === key)?.rule;
          return [key, rule ? fuelBandOf(rule, end) : { share: 0, start: end }];
        }),
      ) as Record<FuelBandKey, { share: number; start: number }>;
    return { now: of(scenario.sources), preset: of(supplyPresets[demandPreset][active].sources) };
  }, [scenario, demandPreset, active]);
  const spacer = <DisclosureHandle opened={false} onToggle={() => {}} label="" expandable={false} />;
  const twh = (key: string) => toTWh(plan.fuels.find((p) => p.source === key && p.year === horizonYear)?.energy ?? 0);

  const shareRow = (key: FuelBandKey) => {
    const value = Math.round(bands.now[key].share * 100);
    const label = t.sources[key]!;
    const set = (patch: { share?: number; start?: number }) => setFuelBand(key, patch);
    return (
      <HalfRow key={key}>
        <CenteredSlider
          leading={spacer}
          label={label}
          color={colorFor(sourceColors, key, 0)}
          iconKey={key}
          value={value}
          range={centeredRange(Math.round(bands.preset[key].share * 100), 10, 0)}
          onChange={(v) => set({ share: Math.round(v) / 100 })}
          thumbLabel={t.thumb(label!, t.share(horizonYear))}
          formatValue={(v) => `${v.toFixed(0)}%`}
          sideValue={`${fmt(twh(key), 0)} TWh`}
          gear={gear(`fuel:${key}`, he.plan.details(label!))}
        >
          <Stack gap="xs">
            <Text size="xs" c="dimmed">
              {t.share(horizonYear)}: {value}%
            </Text>
            <NumberInput
              size="xs"
              label={he.supply.rule.shareStart}
              allowDecimal={false}
              value={bands.now[key].start}
              onChange={(v) => typeof v === 'number' && set({ start: Math.round(v) })}
            />
          </Stack>
        </CenteredSlider>
      </HalfRow>
    );
  };

  const residual = (key: string, color: string) => (
    <HalfRow key={key}>
      <SummaryRow leading={spacer} color={color} iconKey={key} label={t.sources[key]!} note={t.residual} side={`${fmt(twh(key), 0)} TWh`} />
    </HalfRow>
  );

  return (
    <>
      <Text size="sm" fw={700} mt="xs">
        {c.fuels}
      </Text>
      <Stack gap={0}>
        {SHARE_BANDS.map(shareRow)}
        {residual('importFossil', colorFor(sourceColors, 'importFossil', 0)!)}
      </Stack>
      <Text size="sm" fw={700} mt="xs">
        {c.gas}
      </Text>
      <Stack gap={0}>{residual(GAS_DIRECT_KEY, sourceColors.gasDirect!)}</Stack>
    </>
  );
}
