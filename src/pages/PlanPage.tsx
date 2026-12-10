import { useMemo } from 'react';
import { cumulativeGasBcm, gasFleet, kpiYears, peakGasFleet } from '../model/kpis';
import { computeLandUse, landTotalAt } from '../model/landUse';
import { GAS_DIRECT_KEY } from '../model/scenarioPlan';
import { toGW, toKm2, toPct, toTWh } from '../model/units';
import { Alert, Grid, SimpleGrid, Stack } from '@mantine/core';
import { KpiCard } from '../components/layout/KpiCard';
import { SharedScaleProvider } from '../components/charts/sharedScale';
import { DemandColumn } from '../components/plan/DemandColumn';
import { SupplyColumn } from '../components/plan/SupplyColumn';
import { he } from '../i18n/he';
import { useDemandStore } from '../store/demandStore';
import { useModeSupply } from '../store/usePlanSeries';
import { useSeries } from '../store/useSeries';
import { useSupplyStore } from '../store/supplyStore';
import { useUiStore } from '../store/uiStore';
import { fmt, fmtPct } from '../utils/format';

/**
 * The plan page: KPI cards on top, then the demand chart and the supply chart side by side, each with its panel below.
 * The supply KPIs follow the free / demand-limited switch of the supply chart.
 */
export function PlanPage() {
  const demandName = useDemandStore((s) => s.scenario.name);
  const supplyRef = useSupplyStore((s) => s.scenario.demandScenarioRef);
  const targetYear = useUiStore((s) => s.targetYear);
  const { gap, measured } = useSeries();
  const horizonYear = useDemandStore((s) => s.scenario.horizonYear);
  // Each card shows the target year and the horizon year (default: 2035 and 2050).
  const rows = kpiYears(targetYear, horizonYear)
    .map((year) => ({ g: gap.find((x) => x.year === year), m: measured.find((x) => x.year === year) }))
    .filter((r): r is { g: (typeof gap)[number]; m: (typeof measured)[number] | undefined } => !!r.g);
  const s = he.supply;
  const { years } = useSeries();
  const mode = useModeSupply();
  const t = he.plan;
  // Gas KPIs: the installed gas-burning fleet (peak over the whole period with its year), and the gas used from the
  // base year through each card year: burnt for power plus direct gas.
  const { scenario: modeScenario, points: modePoints, plan: modePlan } = mode;
  const gas = useMemo(() => {
    const fleet = gasFleet(modeScenario, years);
    const direct = modePlan.fuels.filter((p) => p.source === GAS_DIRECT_KEY);
    return {
      peak: peakGasFleet(fleet),
      at: (year: number) => fleet.find((p) => p.year === year)?.power ?? 0,
      bcm: (year: number) => cumulativeGasBcm(modeScenario, modePoints, direct, year),
    };
  }, [modeScenario, modePoints, modePlan, years]);

  // Land use: the land the supply occupies (each source keeps the footprint of the year its capacity was built).
  const land = useMemo(() => {
    const points = computeLandUse(modeScenario, years);
    return (year: number) => landTotalAt(modeScenario, points, year);
  }, [modeScenario, years]);

  return (
    <Stack gap="md">
      {supplyRef && supplyRef !== demandName && (
        <Alert color="yellow" variant="light">
          {s.mismatch(supplyRef, demandName)}
        </Alert>
      )}
      <SimpleGrid cols={{ base: 1, xs: 2, md: 3, lg: 6 }} spacing="sm">
        <KpiCard
          label={he.plan.netDemand}
          values={rows.map(({ g, m }) => ({
            year: g.year,
            value: `${fmt(toTWh(g.demandEnergy), 0)} ${t.units.twh}`,
            hint:
              m && toTWh(m.grossEnergy - m.netEnergy) > 0.05 ? he.plan.grossHint(fmt(toTWh(m.grossEnergy), 0)) : undefined,
          }))}
        />
        <KpiCard
          label={he.demand.peak}
          values={rows.map(({ g }) => ({ year: g.year, value: `${fmt(toGW(g.peakDemand))} ${t.units.gw}` }))}
        />
        <KpiCard
          label={t.gasCapacity}
          values={rows.map(({ g }, i) => ({
            year: g.year,
            value: `${fmt(toGW(gas.at(g.year)))} ${t.units.gw}`,
            hint:
              i === rows.length - 1 && gas.peak
                ? t.gasCapacityPeak(fmt(toGW(gas.peak.power)), gas.peak.year)
                : undefined,
          }))}
        />
        <KpiCard
          label={t.gasCumulative}
          values={rows.map(({ g }, i) => ({
            year: g.year,
            value: `${fmt(gas.bcm(g.year), 0)} ${t.units.bcm}`,
            hint: i === 0 ? t.gasCumulativeFrom(years[0]!) : undefined,
          }))}
        />
        <KpiCard
          label={t.landUse}
          values={rows.map(({ g }) => {
            const { total, pv } = land(g.year);
            return {
              year: g.year,
              value: `${fmt(toKm2(total), 0)} ${t.units.km2}`,
              hint: total > 0 ? t.landUseHint(fmtPct((pv / total) * 100)) : undefined,
            };
          })}
        />
        <KpiCard
          label={s.renewable}
          values={rows.map(({ g }) => ({
            year: g.year,
            value: fmtPct(toPct(mode.gap.find((x) => x.year === g.year)?.renewableShare ?? g.renewableShare)),
          }))}
        />
      </SimpleGrid>
      <SharedScaleProvider>
        <Grid gutter="md">
          <Grid.Col span={{ base: 12, lg: 6 }}>
            <DemandColumn />
          </Grid.Col>
          <Grid.Col span={{ base: 12, lg: 6 }}>
            <SupplyColumn />
          </Grid.Col>
        </Grid>
      </SharedScaleProvider>
    </Stack>
  );
}
