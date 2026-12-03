import { NumberInput, SegmentedControl, SimpleGrid, Stack, Text } from '@mantine/core';
import { he } from '../../i18n/he';
import { END_USE_CARRIERS, endUseDefaults, endUseValue, withEndUse } from '../../data/endUse';
import type { EndUseSpec, SectorDemand } from '../../schema';
import { round2 } from '../../model/math';
import { fromPct, fromTWh, toPct, toTWh } from '../../model/units';
import { numOr } from './inputs';
import { ParamTabs, type ParamTab } from './ParamTabs';

interface Props {
  sector: SectorDemand;
  baseYear: number;
  horizonYear: number;
  onChange: (patch: Partial<SectorDemand>) => void;
}

/** The end-use fields shown per carrier: the display scale (from SI) and the step. */
const END_USE_FIELDS = [
  { field: 'efficiency', label: he.supply.efficiency, scale: 100, step: 1 },
  { field: 'capitalCost', label: he.supply.capitalCost, scale: 1e3, step: 10 },
  { field: 'fixedCost', label: he.supply.fixedCost, scale: 1e3, step: 1 },
  { field: 'operatingLife', label: he.supply.operatingLife, scale: 1, step: 1 },
  { field: 'capacityFactor', label: he.supply.capacityFactor, scale: 1, step: 0.05 },
] as const satisfies readonly { field: keyof EndUseSpec; label: string; scale: number; step: number }[];

/**
 * The sector's parameters in the panel behind its three-dots button, in tabs: base value, curve, efficiency and load
 * factor; sub-sector growth; and (for a sector whose carrier mix the OSeMOSYS model chooses) its end-use technologies,
 * which override the kind's defaults. A tab shows only when the sector has something in it.
 */
export function SectorDetails({ sector, baseYear, horizonYear, onChange }: Props) {
  const t = he.demand;
  const midYear = sector.sMidYear ?? Math.round((baseYear + horizonYear) / 2);
  const endUse = endUseDefaults(sector.key);
  const subSectors = sector.subSectors?.length ? sector.subSectors : undefined;
  const generalTab = (
    <Stack gap="xs">
      {sector.series && (
        <Text size="xs" c="dimmed">
          {he.workbook.seriesNote}
        </Text>
      )}
      <NumberInput
        size="xs"
        label={t.baseTWh}
        disabled={!!sector.series}
        min={0}
        step={0.5}
        decimalScale={2}
        value={round2(toTWh(sector.baseEnergy))}
        onChange={(v) => onChange({ baseEnergy: fromTWh(Math.max(0, numOr(v, toTWh(sector.baseEnergy)))) })}
      />
      <div>
        <Text size="xs" fw={500} mb={2}>
          {t.curve}
        </Text>
        <SegmentedControl
          size="xs"
          fullWidth
          value={sector.curve}
          onChange={(curve) => onChange({ curve: curve as SectorDemand['curve'] })}
          data={(['linear', 'exp', 's'] as const).map((c) => ({ value: c, label: t.curves[c] }))}
        />
      </div>
      {sector.curve === 's' && (
        <NumberInput
          size="xs"
          label={t.sMidYear}
          min={baseYear}
          max={horizonYear}
          value={midYear}
          onChange={(v) => onChange({ sMidYear: Math.round(numOr(v, midYear)) })}
        />
      )}
      <NumberInput
        size="xs"
        label={t.efficiency}
        min={0}
        max={20}
        step={0.1}
        decimalScale={2}
        value={toPct(sector.efficiencyRate)}
        onChange={(v) =>
          onChange({ efficiencyRate: fromPct(Math.min(20, Math.max(0, numOr(v, toPct(sector.efficiencyRate))))) })
        }
      />
      <NumberInput
        size="xs"
        label={t.loadFactor}
        min={0.05}
        max={1}
        step={0.05}
        decimalScale={2}
        value={sector.loadFactor}
        onChange={(v) => onChange({ loadFactor: Math.min(1, Math.max(0.05, numOr(v, sector.loadFactor))) })}
      />
    </Stack>
  );

  const subSectorsTab = subSectors && (
    <Stack gap="xs">
      <Text size="xs" fw={500}>
        {t.subSectors}
      </Text>
      <SimpleGrid cols={2} spacing="xs" verticalSpacing={4}>
        {subSectors.map((sub) => (
          <NumberInput
            key={sub.key}
            size="xs"
            label={sub.label}
            description={t.subShare(`${Math.round(sub.elecShare * 100)}%`)}
            aria-label={t.subGrowthThumb(sub.label)}
            step={0.5}
            decimalScale={2}
            placeholder={String(round2(toPct(sector.growthRate)))}
            value={sub.growthRate === undefined ? '' : round2(toPct(sub.growthRate))}
            onChange={(v) =>
              onChange({
                subSectors: subSectors.map((x) =>
                  x.key === sub.key
                    ? { ...x, growthRate: v === '' ? undefined : fromPct(numOr(v, toPct(sector.growthRate))) }
                    : x,
                ),
              })
            }
          />
        ))}
      </SimpleGrid>
    </Stack>
  );

  const endUseTab = endUse && (
    <Stack gap="xs">
      <Text size="xs" c="dimmed">
        {t.endUse}
      </Text>
      {END_USE_CARRIERS.map((carrier) => (
        <div key={carrier}>
          <Text size="xs" fw={500} mb={2}>
            {he.plan.carriers[carrier]}
          </Text>
          <SimpleGrid cols={3} spacing="xs" verticalSpacing={4}>
            {END_USE_FIELDS.map(({ field, label, scale, step }) => {
              const own = sector.endUse?.[carrier]?.[field];
              const def = endUse[carrier][field];
              const integer = field === 'operatingLife';
              return (
                <NumberInput
                  key={field}
                  size="xs"
                  label={label}
                  min={0}
                  step={step}
                  decimalScale={integer ? 0 : 3}
                  placeholder={def === undefined ? '' : String(Number((def * scale).toPrecision(6)))}
                  value={own === undefined ? '' : Number((own * scale).toPrecision(6))}
                  onChange={(v) =>
                    onChange({
                      endUse: withEndUse(
                        sector.endUse,
                        carrier,
                        field,
                        typeof v === 'number' ? endUseValue(field, v / scale) : undefined,
                      ),
                    })
                  }
                />
              );
            })}
          </SimpleGrid>
        </div>
      ))}
    </Stack>
  );

  const tabs: ParamTab[] = [{ value: 'general', label: t.tabs.general, content: generalTab }];
  if (subSectors) tabs.push({ value: 'subSectors', label: t.tabs.subSectors, content: subSectorsTab });
  if (endUse) tabs.push({ value: 'endUse', label: t.tabs.endUse, content: endUseTab });
  return <ParamTabs tabs={tabs} />;
}
