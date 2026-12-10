import { ActionIcon, Box, Button, Group, Paper, Stack, Table, Text, Tooltip } from '@mantine/core';
import type { ReactNode } from 'react';
import { FUEL_COMMODITIES, sampleSystem } from '../../data/lcoeSystem';
import { he } from '../../i18n/he';
import { fromPct, J_PER_BARREL, J_PER_KG_H2, J_PER_MMBTU, J_PER_TONNE_COAL, toPct } from '../../model/units';
import { useDemandStore } from '../../store/demandStore';
import { useModelStore } from '../../store/modelStore';
import { CarbonPriceEditor } from './CarbonPriceEditor';
import { DraftNumber } from './DraftNumber';

/** How a fuel's price is shown: display = $/J × factor, in the unit people quote it in (gas: MMBtu, coal: ton, liquid fuels: barrel). */
const FUEL_UNITS: Record<string, { factor: number; unit: string }> = {
  NaturalGas: { factor: J_PER_MMBTU, unit: '$/MMBtu' },
  LNG: { factor: J_PER_MMBTU, unit: '$/MMBtu' },
  Coal: { factor: J_PER_TONNE_COAL, unit: '$/ton' },
  FuelOil: { factor: J_PER_BARREL, unit: '$/barrel' },
  OilProducts: { factor: J_PER_BARREL, unit: '$/barrel' },
  CleanFuel: { factor: J_PER_BARREL, unit: '$/barrel' },
  Hydrogen: { factor: J_PER_KG_H2, unit: '$/kg' },
};

/** A field with the marker and the reset of a value that differs from the sample. */
function Overridable({ differs, onReset, children }: { differs: boolean; onReset: () => void; children: React.ReactNode }) {
  const t = he.assumptions.system;
  return (
    <Group gap={4} align="flex-end" wrap="nowrap">
      {children}
      <Box w={16} h={30} style={{ display: 'flex', alignItems: 'center' }}>
        {differs && (
          <Tooltip label={`${t.differs} · ${t.reset}`}>
            <ActionIcon size="xs" variant="subtle" color="orange" onClick={onReset} aria-label={t.reset}>
              <span style={{ fontSize: 12, lineHeight: 1 }}>●</span>
            </ActionIcon>
          </Tooltip>
        )}
      </Box>
    </Group>
  );
}

/** One of the box's panels: a bordered area with its own small title. */
function Panel({ title, tip, children }: { title: string; tip?: string; children: ReactNode }) {
  const heading = (
    <Text size="sm" fw={600} style={tip ? { cursor: 'help' } : undefined}>
      {title}
      {tip ? ' ⓘ' : ''}
    </Text>
  );
  return (
    <Paper withBorder p="xs" radius="md" bg="var(--mantine-color-gray-0)">
      <Stack gap={6}>
        {tip ? (
          <Tooltip label={tip} multiline w={300} withArrow>
            {heading}
          </Tooltip>
        ) : (
          heading
        )}
        {children}
      </Stack>
    </Paper>
  );
}

/** The fuel import prices as a table: the base-year price and the horizon-year price (a different one = a linear change). */
function FuelPrices() {
  const t = he.assumptions.system;
  const baseYear = useDemandStore((s) => s.scenario.baseYear);
  const horizon = useDemandStore((s) => s.scenario.horizonYear);
  const overrides = useModelStore((s) => s.overrides);
  const setFuelPrice = useModelStore((s) => s.setFuelPrice);
  const setFuelPriceEnd = useModelStore((s) => s.setFuelPriceEnd);
  return (
    <Panel title={t.fuelPrices} tip={t.fuelTrendHint}>
      <Table withRowBorders={false} verticalSpacing={2} horizontalSpacing={6} fz="xs" w="auto">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>{t.fuelColumn}</Table.Th>
            <Table.Th>{t.fuelUnit}</Table.Th>
            <Table.Th>{t.fuelPriceIn(baseYear)}</Table.Th>
            <Table.Th>{t.fuelPriceIn(horizon)}</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {sampleSystem.fuels
            .filter((f) => FUEL_COMMODITIES.has(f.commodity) && FUEL_UNITS[f.commodity])
            .map((f) => {
              const u = FUEL_UNITS[f.commodity];
              const start = overrides.fuelPrices?.[f.commodity] ?? f.price;
              const end = overrides.fuelPricesEnd?.[f.commodity] ?? start;
              const name = t.fuels[f.commodity] ?? f.commodity;
              return (
                <Table.Tr key={f.commodity}>
                  <Table.Td>{name}</Table.Td>
                  <Table.Td style={{ direction: 'ltr', textAlign: 'right' }}>{u!.unit}</Table.Td>
                  <Table.Td>
                    <Overridable differs={overrides.fuelPrices?.[f.commodity] !== undefined} onReset={() => setFuelPrice(f.commodity, undefined)}>
                      <DraftNumber
                        ariaLabel={`${name} ${t.fuelPriceIn(baseYear)}`}
                        value={Number((start * u!.factor).toPrecision(6))}
                        onValue={(v) => v !== undefined && setFuelPrice(f.commodity, v / u!.factor)}
                        min={0}
                        max={1000}
                        step={0.5}
                        decimals={3}
                        w={72}
                      />
                    </Overridable>
                  </Table.Td>
                  <Table.Td>
                    <Overridable differs={overrides.fuelPricesEnd?.[f.commodity] !== undefined} onReset={() => setFuelPriceEnd(f.commodity, undefined)}>
                      <DraftNumber
                        ariaLabel={`${name} ${t.fuelPriceIn(horizon)}`}
                        value={Number((end * u!.factor).toPrecision(6))}
                        onValue={(v) => v !== undefined && setFuelPriceEnd(f.commodity, v / u!.factor)}
                        min={0}
                        max={1000}
                        step={0.5}
                        decimals={3}
                        w={72}
                      />
                    </Overridable>
                  </Table.Td>
                </Table.Tr>
              );
            })}
        </Table.Tbody>
      </Table>
    </Panel>
  );
}

/**
 * "System and prices" (docs/OPTIMISE-ASSUMPTIONS-PLAN.md, 6.1): the carbon price path, the discount rate, the planning
 * reserve factor and the fuel import prices of an optimisation run. They are the sample values of `energySystem.json`
 * unless changed here; a changed value is marked with a dot (click to reset it). They go in the run request and are saved
 * with the run; the LCOE column follows them. Three panels: on the right the carbon price (entry fields, the chart below
 * them) and, under it, the discount rate and the reserve; on the left the fuel price table.
 */
export function SystemBox() {
  const t = he.assumptions.system;
  const overrides = useModelStore((s) => s.overrides);
  const setDiscountRate = useModelStore((s) => s.setDiscountRate);
  const setReserveMargin = useModelStore((s) => s.setReserveMargin);
  const clear = useModelStore((s) => s.clear);
  const rate = overrides.discountRate ?? sampleSystem.discountRate;
  const reserve = overrides.reserveMargin ?? sampleSystem.reserveMargin;
  return (
    <Paper withBorder p="xs" radius="md">
      <Stack gap="xs">
        <Group justify="space-between" align="center" wrap="nowrap">
          <Group gap="xs" align="baseline">
            <Text fw={600} size="sm">
              {t.title}
            </Text>
            <Text size="xs" c="dimmed">
              {t.intro}
            </Text>
          </Group>
          <Button size="compact-xs" variant="default" onClick={clear} disabled={Object.keys(overrides).length === 0}>
            {t.resetAll}
          </Button>
        </Group>
        <Group gap="sm" align="flex-start" wrap="wrap">
          <Stack gap="sm" style={{ flex: '1 1 380px', minWidth: 0 }}>
            <Panel title={t.carbon} tip={t.carbonHint}>
              <CarbonPriceEditor />
            </Panel>
            <Panel title={t.systemParams}>
              <Group gap="md" align="flex-end" wrap="nowrap">
                <Overridable differs={overrides.discountRate !== undefined} onReset={() => setDiscountRate(undefined)}>
                  <DraftNumber
                    label={t.discountRate}
                    value={Number(toPct(rate).toPrecision(6))}
                    onValue={(v) => setDiscountRate(v === undefined ? undefined : fromPct(v))}
                    min={0}
                    max={30}
                    step={0.5}
                    decimals={2}
                    w={80}
                    suffix=" %"
                  />
                </Overridable>
                <Tooltip label={t.reserveHint} multiline w={260} withArrow>
                  <Box>
                    <Overridable differs={overrides.reserveMargin !== undefined} onReset={() => setReserveMargin(undefined)}>
                      <DraftNumber
                        label={t.reserveMargin}
                        value={Number(reserve.toPrecision(6))}
                        onValue={(v) => setReserveMargin(v)}
                        min={1}
                        max={3}
                        step={0.05}
                        decimals={2}
                        w={80}
                      />
                    </Overridable>
                  </Box>
                </Tooltip>
              </Group>
            </Panel>
          </Stack>
          <FuelPrices />
        </Group>
      </Stack>
    </Paper>
  );
}
