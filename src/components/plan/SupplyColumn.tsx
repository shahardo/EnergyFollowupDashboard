import { Button, Group, Paper, Text, Title } from '@mantine/core';
import classes from './planColumns.module.css';
import { useMemo } from 'react';
import { SUPPLY_PRESETS } from '../../data/baseline';
import { he } from '../../i18n/he';
import { SCALE_FROM_YEAR } from '../../model/supply';
import { useDemandStore } from '../../store/demandStore';
import { useSupplyStore } from '../../store/supplyStore';
import { useLimitedSupply } from '../../store/usePlanSeries';
import { useUiStore } from '../../store/uiStore';
import { supplyPresetColors } from '../charts/palette';
import { AutoFillPanel } from '../controls/AutoFillPanel';
import { GroupLevelControl } from '../controls/GroupLevelControl';
import { CoveragePanel } from './CoveragePanel';
import { ModeToggle } from './ModeToggle';
import { ScenarioSelect } from './ScenarioSelect';
import { ShortfallAlert } from './ShortfallAlert';
import { SupplyChartFree } from './SupplyChartFree';
import { SupplyChartLimited } from './SupplyChartLimited';
import { SupplyParams } from './SupplyParams';
import { supplyGroupKeys } from './supplyGroups';
import { ViewSelect } from './ViewSelect';

/** Options for the supply chart's view selector: supply channel (source), or final energy (carriers). */
const SUPPLY_VIEW_OPTIONS = [
  { value: 'sources' as const, label: he.viewBy.channel },
  { value: 'carriers' as const, label: he.viewBy.finalEnergy },
];

/**
 * The supply column of the plan page. The chart card has the view selector, the free / demand-limited switch and the
 * policy menu; below it the parameter panel (carrier sections > categories > channels, one row per channel with its ⋯
 * panel) and, in the free mode, the coverage panel and the auto-adjust panel. In the limited mode a thin warning shows
 * when the gas build rate leaves some years uncovered, with a button that writes the computed gas curve to the scenario.
 */
export function SupplyColumn() {
  const scenario = useSupplyStore((s) => s.scenario);
  const active = useSupplyStore((s) => s.active);
  const select = useSupplyStore((s) => s.select);
  const demandPreset = useSupplyStore((s) => s.demandPreset);
  const applyAutoFill = useSupplyStore((s) => s.applyAutoFill);
  const undo = useSupplyStore((s) => s.undoAutoFill);
  const canUndo = useSupplyStore((s) => s.previous !== null);
  const baseYear = useDemandStore((s) => s.scenario.baseYear);
  const horizonYear = useDemandStore((s) => s.scenario.horizonYear);
  const limited = useUiStore((s) => s.supplyLimit === 'limited');
  const detail = useUiStore((s) => s.detail);
  const supplyView = useUiStore((s) => s.supplyView);
  const setSupplyView = useUiStore((s) => s.setSupplyView);
  const computed = useLimitedSupply(limited);
  const groupKeys = useMemo(() => supplyGroupKeys(scenario.sources, supplyView), [scenario.sources, supplyView]);
  const t = he.plan;

  const titleControls = (
    <ViewSelect
      ariaLabel={he.viewBy.supplyAriaLabel}
      value={supplyView}
      options={SUPPLY_VIEW_OPTIONS}
      onChange={setSupplyView}
    />
  );
  const controls = (
    <Group gap={6} wrap="nowrap">
      <ModeToggle />
      <ScenarioSelect
        id="supply-scenario"
        ariaLabel={t.supplyScenario}
        value={active}
        presets={SUPPLY_PRESETS}
        labels={t.supplyPresets}
        colors={supplyPresetColors}
        onChange={select}
      />
    </Group>
  );
  const header = { title: he.viewBy.supplyLabel, titleControls, controls };

  return (
    <div className={classes.column}>
      <div className={classes.top}>
        {limited ? <SupplyChartLimited {...header} /> : <SupplyChartFree {...header} />}
        {limited && <ShortfallAlert />}
      </div>

      <div className={classes.bottom}>
      <Paper withBorder p="sm" radius="md">
        <Group justify="space-between" mb={4} wrap="nowrap">
          <Title order={3} fz="sm">
            {t.supplyParams}
          </Title>
          <Group gap="sm" wrap="nowrap">
            {canUndo && (
              <Button size="compact-xs" variant="subtle" title={he.supplyLimit.undoHint} onClick={undo}>
                {he.supplyLimit.undo}
              </Button>
            )}
            {computed && (
              <Button
                size="compact-xs"
                variant="subtle"
                title={he.supplyLimit.applyHint}
                onClick={() => applyAutoFill(computed.scenario)}
              >
                {he.supplyLimit.apply}
              </Button>
            )}
            <GroupLevelControl keys={groupKeys} />
          </Group>
        </Group>
        {detail === 'high' && (
          <Text size="xs" c="dimmed" mb={4}>
            {t.fittedTo(t.demandPresets[demandPreset].label)}. {t.supplyHint(horizonYear, SCALE_FROM_YEAR)}
          </Text>
        )}
        <SupplyParams view={supplyView} baseYear={baseYear} horizonYear={horizonYear} />
      </Paper>

      {!limited && <CoveragePanel />}
      {!limited && <AutoFillPanel />}
      </div>
    </div>
  );
}
