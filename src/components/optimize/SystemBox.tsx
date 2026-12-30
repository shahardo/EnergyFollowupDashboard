import { ActionIcon, Box, Button, Group, Paper, Stack, Table, Text, Tooltip } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import type { ReactNode } from 'react';
import { FUEL_UNITS } from '../../data/fuelUnits';
import { FUEL_COMMODITIES, sampleSystem } from '../../data/lcoeSystem';
import { he } from '../../i18n/he';
import { downloadBlob } from '../../io/download';
import { assertFileSize, FileTooLargeError } from '../../io/fileLimits';
import { isAbort, isEmbedded, pickFileWithInput } from '../../io/scenarioFiles';
import { parseSystemRows, systemRows } from '../../io/systemWorkbook';
import { parseTechnologyRows, technologyRows } from '../../io/technologyWorkbook';
import { readSheets, writeSheets, XLSX_MIME } from '../../io/xlsx';
import { fromBCM, fromPct, toBCM, toPct } from '../../model/units';
import { useDemandStore } from '../../store/demandStore';
import { useModelStore } from '../../store/modelStore';
import { useSupplyStore } from '../../store/supplyStore';
import { fmt, ltr } from '../../utils/format';
import { notifyError } from '../../utils/notify';
import { ExcelExportIcon, ExcelImportIcon } from '../layout/icons';
import { CarbonPriceEditor } from './CarbonPriceEditor';
import { DraftNumber } from './DraftNumber';

/**
 * The box's Excel buttons: export the "system and prices" values and the technology table as two sheets, and import a
 * workbook back (each sheet is recognised by its columns; the system sheet is a full snapshot of the overrides, the
 * technology sheet changes only the source fields that differ). Disabled when embedded (the Artifact can't download or
 * open files, and the optimisation tab needs the server anyway).
 */
function SystemFileButtons() {
  const t = he.assumptions.system.file;
  const overrides = useModelStore((s) => s.overrides);
  const setOverrides = useModelStore((s) => s.setOverrides);
  const baseYear = useDemandStore((s) => s.scenario.baseYear);
  const horizon = useDemandStore((s) => s.scenario.horizonYear);
  const sources = useSupplyStore((s) => s.scenario.sources);
  const updateSources = useSupplyStore((s) => s.updateSources);

  const exportExcel = async () => {
    try {
      const system = systemRows(overrides, baseYear, horizon);
      const techs = technologyRows(sources, baseYear);
      const sheets = [
        { name: t.sheet, rows: system },
        { name: t.techSheet, rows: techs },
      ];
      await downloadBlob(await writeSheets(sheets), 'model-assumptions.xlsx');
    } catch (e) {
      notifyError(e);
    }
  };

  const importExcel = async () => {
    try {
      const file = await pickFileWithInput(`.xlsx,${XLSX_MIME}`);
      assertFileSize(file.size);
      const sheets = await readSheets(await file.arrayBuffer());
      const system = sheets.map(parseSystemRows);
      const techs = sheets.map((rows) => parseTechnologyRows(rows, sources, baseYear, horizon));
      const sys = system.find((r) => r.ok);
      const tech = techs.find((r) => r.ok);
      if (sys?.ok) {
        setOverrides(sys.overrides);
        notifications.show({ color: 'teal', message: t.loaded(sys.rows, sys.ignored) });
      } else if (system.some((r) => !r.ok && r.reason === 'invalid')) {
        notifications.show({ color: 'red', message: t.invalid });
      }
      if (tech?.ok) {
        if (tech.changed) updateSources(tech.patches);
        notifications.show({ color: 'teal', message: t.loadedTech(tech.changed, tech.ignored, tech.badCells) });
      }
      if (!sys?.ok && !tech?.ok && !system.some((r) => !r.ok && r.reason === 'invalid')) {
        notifications.show({ color: 'red', message: t.noColumns });
      }
    } catch (e) {
      if (!isAbort(e)) {
        notifications.show({ color: 'red', message: e instanceof FileTooLargeError ? e.message : t.error });
      }
    }
  };

  return (
    <Group gap={4} wrap="nowrap">
      <Tooltip label={t.exportExcel}>
        <ActionIcon size="md" variant="light" color="green" aria-label={t.exportExcel} onClick={exportExcel} disabled={isEmbedded}>
          <ExcelExportIcon size={18} />
        </ActionIcon>
      </Tooltip>
      <Tooltip label={t.importExcel}>
        <ActionIcon size="md" variant="light" color="green" aria-label={t.importExcel} onClick={importExcel} disabled={isEmbedded}>
          <ExcelImportIcon size={18} />
        </ActionIcon>
      </Tooltip>
    </Group>
  );
}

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

/** One of the box's panels: a bordered area with its own small title; `grow` lets it take its share of the free width of its row. */
function Panel({ title, tip, grow, children }: { title: string; tip?: string; grow?: boolean; children: ReactNode }) {
  const heading = (
    <Text size="sm" fw={600} style={tip ? { cursor: 'help' } : undefined}>
      {title}
      {tip ? ' ⓘ' : ''}
    </Text>
  );
  return (
    <Paper
      withBorder
      p="xs"
      radius="md"
      bg="var(--surface-sunken)"
      style={grow ? { flex: '1 1 auto' } : undefined}
    >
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

/** The natural-gas limits: a yearly cap (BCM/y) and the total available from the base year (BCM); empty = no limit. */
function GasLimits() {
  const t = he.assumptions.system.gas;
  const baseYear = useDemandStore((s) => s.scenario.baseYear);
  const overrides = useModelStore((s) => s.overrides);
  const setGasAnnualMax = useModelStore((s) => s.setGasAnnualMax);
  const setGasTotalMax = useModelStore((s) => s.setGasTotalMax);
  const annual = overrides.gasAnnualMax;
  const total = overrides.gasTotalMax;
  return (
    <Panel title={t.title} tip={t.hint} grow>
      <Stack gap={6}>
        <Overridable differs={annual !== undefined} onReset={() => setGasAnnualMax(undefined)}>
          <DraftNumber
            label={`${t.annual} ${ltr(`(${t.annualUnit})`)}`}
            value={annual === undefined ? undefined : Number(toBCM(annual).toPrecision(6))}
            onValue={(v) => setGasAnnualMax(v === undefined ? undefined : fromBCM(v))}
            min={0}
            max={1000}
            step={1}
            decimals={2}
            w={130}
            allowEmpty
            placeholder={t.none}
          />
        </Overridable>
        <Overridable differs={total !== undefined} onReset={() => setGasTotalMax(undefined)}>
          <DraftNumber
            label={`${t.total(baseYear)} ${ltr(`(${t.totalUnit})`)}`}
            value={total === undefined ? undefined : Number(toBCM(total).toPrecision(6))}
            onValue={(v) => setGasTotalMax(v === undefined ? undefined : fromBCM(v))}
            min={0}
            max={100000}
            step={50}
            decimals={1}
            w={130}
            allowEmpty
            placeholder={t.none}
          />
        </Overridable>
      </Stack>
    </Panel>
  );
}

/**
 * The emissions target: the model caps the net CO₂ of every year after the history years on a straight line down to the
 * target at the horizon. The target is a percent of the base year's emissions; empty = no target (and then the removal
 * is not in the model).
 */
function TargetPanel() {
  const t = he.assumptions.system.target;
  const horizon = useDemandStore((s) => s.scenario.horizonYear);
  const overrides = useModelStore((s) => s.overrides);
  const setEmissionTarget = useModelStore((s) => s.setEmissionTarget);
  const target = overrides.emissionTarget;
  return (
    <Panel title={t.title} tip={t.hint} grow>
      <Overridable differs={target !== undefined} onReset={() => setEmissionTarget(undefined)}>
        <DraftNumber
          label={t.field(horizon)}
          value={target === undefined ? undefined : Number(toPct(target).toPrecision(6))}
          onValue={(v) => setEmissionTarget(v === undefined ? undefined : fromPct(v))}
          min={0}
          max={100}
          step={5}
          decimals={1}
          w={150}
          allowEmpty
          placeholder={t.none}
          suffix=" %"
        />
      </Overridable>
      <Text size="xs" c="dimmed">
        {target === undefined ? t.noTarget : target === 0 ? t.netZero : t.summary(fmt(toPct(target), 0), horizon)}
      </Text>
    </Panel>
  );
}

/** The price of carbon removal (CDR), which fills what the sources cannot cut to reach the target. */
function CdrPanel() {
  const t = he.assumptions.system.target;
  const overrides = useModelStore((s) => s.overrides);
  const setCdrPrice = useModelStore((s) => s.setCdrPrice);
  return (
    <Panel title={t.cdr} tip={t.cdrHint} grow>
      <Group gap={4} align="flex-start" wrap="nowrap">
        <CarbonPriceEditor value={overrides.cdrPrice} onChange={setCdrPrice} variant="cdr" />
        <Box w={16} h={30} style={{ display: 'flex', alignItems: 'center' }}>
          {overrides.cdrPrice !== undefined && (
            <Tooltip label={`${he.assumptions.system.differs} · ${he.assumptions.system.reset}`}>
              <ActionIcon size="xs" variant="subtle" color="orange" onClick={() => setCdrPrice(undefined)} aria-label={he.assumptions.system.reset}>
                <span style={{ fontSize: 12, lineHeight: 1 }}>●</span>
              </ActionIcon>
            </Tooltip>
          )}
        </Box>
      </Group>
    </Panel>
  );
}

/**
 * "System and prices" (docs/OPTIMISE-ASSUMPTIONS-PLAN.md, 6.1): the carbon price path, the discount rate, the planning
 * reserve factor and the fuel import prices of an optimisation run. They are the sample values of `energySystem.json`
 * unless changed here; a changed value is marked with a dot (click to reset it). They go in the run request and are saved
 * with the run; the LCOE column follows them. Three panels: on the right the carbon price (entry fields, the chart below
 * them) with the emissions target at its left and the fuel price table; below, in one line, the CDR price, the discount rate / reserve and the gas limits.
 */
export function SystemBox() {
  const t = he.assumptions.system;
  const overrides = useModelStore((s) => s.overrides);
  const setDiscountRate = useModelStore((s) => s.setDiscountRate);
  const setReserveMargin = useModelStore((s) => s.setReserveMargin);
  const setCarbonPrice = useModelStore((s) => s.setCarbonPrice);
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
          <Group gap="xs" wrap="nowrap">
            <SystemFileButtons />
            <Button size="compact-xs" variant="default" onClick={clear} disabled={Object.keys(overrides).length === 0}>
              {t.resetAll}
            </Button>
          </Group>
        </Group>
        <Group gap="sm" align="stretch" wrap="wrap">
          <Stack gap="sm" style={{ flex: '1 1 600px', minWidth: 0 }}>
            <Group gap="sm" align="stretch" wrap="wrap">
              <Panel title={t.carbon} tip={t.carbonHint} grow>
                <CarbonPriceEditor value={overrides.carbonPrice} onChange={setCarbonPrice} />
              </Panel>
              <TargetPanel />
            </Group>
            <Group gap="sm" align="stretch" wrap="wrap">
              <CdrPanel />
              <Panel title={t.systemParams} grow>
                <Stack gap={6}>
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
                </Stack>
              </Panel>
              <GasLimits />
            </Group>
          </Stack>
          <FuelPrices />
        </Group>
      </Stack>
    </Paper>
  );
}
