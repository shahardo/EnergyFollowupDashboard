import { useMemo } from 'react';
import { NumberInput, Stack, Text } from '@mantine/core';
import { supplyPresets } from '../../data/baseline';
import { planParamsOf } from '../../data/scenarioPlan';
import { he } from '../../i18n/he';
import { centeredRange } from '../../model/sliderRange';
import { GAS_DIRECT_KEY } from '../../model/scenarioPlan';
import { toTWh } from '../../model/units';
import type { ScenarioPlanParams } from '../../schema';
import { useDemandStore } from '../../store/demandStore';
import { useSupplyStore } from '../../store/supplyStore';
import { useModeSupply } from '../../store/usePlanSeries';
import { useSeries } from '../../store/useSeries';
import { fmt } from '../../utils/format';
import { colorFor, sourceColors } from '../charts/palette';
import { CenteredSlider, useSingleGear } from '../controls/CenteredSlider';
import { DisclosureHandle } from '../controls/Disclosure';
import { HalfRow, SummaryRow } from '../controls/GroupCell';

/** The two fuel bands with a share rule: the plan-params group, the band's key. */
const SHARE_BANDS = [
  { group: 'cleanFuels', key: 'importClean' },
  { group: 'hydrogen', key: 'hydrogenImport' },
] as const;

interface Props {
  /** The panel's shared gear (one open ⋯ panel per list), see `useSingleGear`. */
  gear: ReturnType<typeof useSingleGear>;
}

/** The final-use fuel bands of the supply panel: fuel mix shares, and the residual fuel and direct-gas rows. */
export function FuelRows({ gear }: Props) {
  const scenario = useSupplyStore((s) => s.scenario);
  const setPlanParam = useSupplyStore((s) => s.setPlanParam);
  const active = useSupplyStore((s) => s.active);
  const demandPreset = useSupplyStore((s) => s.demandPreset);
  const horizonYear = useDemandStore((s) => s.scenario.horizonYear);
  const { totals } = useSeries();
  const { plan } = useModeSupply();
  const t = he.scenarioPlan;
  const c = he.plan.carriers;
  const params = useMemo(() => planParamsOf(scenario), [scenario]);
  const presetParams = useMemo(() => planParamsOf(supplyPresets[demandPreset][active]), [demandPreset, active]);
  const spacer = <DisclosureHandle opened={false} onToggle={() => {}} label="" expandable={false} />;
  const twh = (key: string) => toTWh(plan.fuels.find((p) => p.source === key && p.year === horizonYear)?.energy ?? 0);

  const shareRow = ({ group, key }: (typeof SHARE_BANDS)[number]) => {
    const value = Math.round(params[group].share * 100);
    const label = t.sources[key];
    const set = (patch: Partial<ScenarioPlanParams[typeof group]>) => setPlanParam(group, patch, totals);
    return (
      <HalfRow key={key}>
        <CenteredSlider
          leading={spacer}
          label={label}
          color={colorFor(sourceColors, key, 0)}
          value={value}
          range={centeredRange(Math.round(presetParams[group].share * 100), 10, 0)}
          onChange={(v) => set({ share: Math.round(v) / 100 })}
          thumbLabel={t.thumb(label, t.share(horizonYear))}
          formatValue={(v) => `${v.toFixed(0)}%`}
          sideValue={`${fmt(twh(key), 0)} TWh`}
          gear={gear(`fuel:${key}`, he.plan.details(label))}
        >
          <Stack gap="xs">
            <Text size="xs" c="dimmed">
              {t.share(horizonYear)}: {value}%
            </Text>
            <NumberInput
              size="xs"
              label={he.supply.rule.shareStart}
              allowDecimal={false}
              value={params[group].start}
              onChange={(v) => typeof v === 'number' && set({ start: Math.round(v) })}
            />
          </Stack>
        </CenteredSlider>
      </HalfRow>
    );
  };

  const residual = (key: string, color: string) => (
    <HalfRow key={key}>
      <SummaryRow leading={spacer} color={color} label={t.sources[key]} note={t.residual} side={`${fmt(twh(key), 0)} TWh`} />
    </HalfRow>
  );

  return (
    <>
      <Text size="sm" fw={700} mt="xs">
        {c.fuels}
      </Text>
      <Stack gap={0}>
        {SHARE_BANDS.map(shareRow)}
        {residual('importFossil', colorFor(sourceColors, 'importFossil', 0))}
      </Stack>
      <Text size="sm" fw={700} mt="xs">
        {c.gas}
      </Text>
      <Stack gap={0}>{residual(GAS_DIRECT_KEY, sourceColors.gasDirect)}</Stack>
    </>
  );
}
