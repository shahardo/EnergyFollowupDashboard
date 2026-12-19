import {
  Badge,
  Button,
  Checkbox,
  Divider,
  Group,
  Modal,
  Select,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Text,
  ThemeIcon,
} from '@mantine/core';
import { useMemo } from 'react';
import { he } from '../../i18n/he';
import type { useScenarioActions } from '../../io/useScenarioActions';
import { clamp } from '../../model/math';
import { yearRange } from '../../model/years';
import type { ScenarioKind } from '../../schema';
import { useApiStore } from '../../store/apiStore';
import { useCompareStore } from '../../store/compareStore';
import { useDemandStore } from '../../store/demandStore';
import { useProjectsStore } from '../../store/projectsStore';
import { useSupplyStore } from '../../store/supplyStore';
import { useUiStore } from '../../store/uiStore';
import type { Look } from '../../theme/look';
import { ActionHeader, Card, PairRow } from './actionParts';
import { CompareIcon, CopyIcon, FolderIcon, ResetIcon, SaveIcon, TableIcon } from './icons';
import { ServerCard } from './ServerCard';

interface Props {
  opened: boolean;
  onClose: () => void;
  tab: 'plan' | 'tracking';
  actions: ReturnType<typeof useScenarioActions>;
  onReset: (kind: ScenarioKind) => void;
}

/** The save, open and actions window, opened from the gear in the corner of the top bar. */
export function ActionsModal({ opened, onClose, tab, actions, onReset }: Props) {
  const t = he.topBar;
  const demandName = useDemandStore((s) => s.scenario.name);
  const baseYear = useDemandStore((s) => s.scenario.baseYear);
  const horizonYear = useDemandStore((s) => s.scenario.horizonYear);
  const targetYear = useUiStore((s) => s.targetYear);
  const setTargetYear = useUiStore((s) => s.setTargetYear);
  const look = useUiStore((s) => s.look);
  const setLook = useUiStore((s) => s.setLook);
  const years = useMemo(() => yearRange(baseYear, horizonYear).map(String), [baseYear, horizonYear]);
  // A target year that was saved outside the scenario's range (for example after opening another file) is shown as the nearest year in the range.
  const shownTarget = clamp(targetYear, baseYear, horizonYear);
  const supplyName = useSupplyStore((s) => s.scenario.name);
  const projectsName = useProjectsStore((s) => s.data.name);
  const compareDemand = useCompareStore((s) => s.demand);
  const compareSupply = useCompareStore((s) => s.supply);
  const clearCompare = useCompareStore((s) => s.clear);
  const compareNames = [compareDemand?.name, compareSupply?.name].filter(Boolean).join(' · ');
  const apiOnline = useApiStore((s) => s.status === 'online');
  const demo = useApiStore((s) => s.demo);
  const setDemo = useApiStore((s) => s.setDemo);

  /** Closes the window and runs the action in the same click, so the file picker works. */
  const run = (fn: () => void) => () => {
    onClose();
    fn();
  };

  const title = (
    <Group gap="sm" wrap="nowrap">
      <ThemeIcon variant="light" color="gray" size={32} radius="xl" fz="lg">
        ⚙
      </ThemeIcon>
      <div>
        <Text fw={700}>{t.actions}</Text>
        <Text size="xs" c="dimmed">
          {t.actionsSubtitle}
        </Text>
      </div>
    </Group>
  );

  return (
    <Modal opened={opened} onClose={onClose} title={title} size="xl" radius="md">
      <Stack gap="md">
        <Group justify="space-between" align="flex-end" gap="sm" wrap="wrap">
          <Group gap={6} wrap="wrap">
            <Text size="xs" c="dimmed">
              {t.current}
            </Text>
            {tab === 'plan' ? (
              <>
                <Badge variant="light" color="blue" tt="none">
                  {t.demandShort}: {demandName}
                </Badge>
                <Badge variant="light" color="teal" tt="none">
                  {t.supplyShort}: {supplyName}
                </Badge>
              </>
            ) : (
              <Badge variant="light" color="blue" tt="none">
                {projectsName}
              </Badge>
            )}
          </Group>
          <Select
            size="xs"
            w={100}
            label={t.targetYear}
            data={years}
            value={String(shownTarget)}
            onChange={(v) => v && setTargetYear(Number(v))}
            allowDeselect={false}
            comboboxProps={{ withinPortal: true }}
          />
        </Group>

        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
          <Card icon={<SaveIcon />} color="teal" title={t.sectionSave} description={t.saveDesc}>
            {tab === 'plan' ? (
              <>
                <PairRow
                  label={t.save}
                  color="teal"
                  variant="filled"
                  onDemand={run(() => actions.save('demand', false))}
                  onSupply={run(() => actions.save('supply', false))}
                />
                <PairRow
                  label={t.saveAs}
                  color="teal"
                  onDemand={run(() => actions.save('demand', true))}
                  onSupply={run(() => actions.save('supply', true))}
                />
              </>
            ) : (
              <Group gap={6} grow>
                <Button size="xs" color="teal" onClick={run(() => actions.save('projects', false))}>
                  {t.save}
                </Button>
                <Button size="xs" variant="light" color="teal" onClick={run(() => actions.save('projects', true))}>
                  {t.saveAs}
                </Button>
              </Group>
            )}
          </Card>

          <Card icon={<FolderIcon />} color="blue" title={t.sectionOpen} description={t.openDesc}>
            <Button size="xs" variant="light" color="blue" fullWidth onClick={run(actions.open)}>
              {t.openFile}
            </Button>
            <Text size="xs" c="dimmed">
              {t.dragHint}
            </Text>
          </Card>

          {tab === 'plan' && (
            <Card icon={<CompareIcon />} color="indigo" title={t.sectionCompare} description={t.compareDesc}>
              <Button size="xs" variant="light" color="indigo" fullWidth onClick={run(actions.loadCompare)}>
                {he.compare.load}
              </Button>
              {compareNames ? (
                <Group gap={6} justify="space-between" wrap="nowrap">
                  <Text size="xs" truncate="end">
                    {he.compare.chip(compareNames)}
                  </Text>
                  <Button size="compact-xs" variant="subtle" color="red" onClick={run(clearCompare)}>
                    {he.compare.clear}
                  </Button>
                </Group>
              ) : (
                <Text size="xs" c="dimmed">
                  {t.noCompare}
                </Text>
              )}
            </Card>
          )}

          <Card icon={<CopyIcon />} color="grape" title={t.sectionDuplicate} description={t.duplicateDesc}>
            {tab === 'plan' ? (
              <PairRow
                color="grape"
                onDemand={run(() => actions.duplicate('demand'))}
                onSupply={run(() => actions.duplicate('supply'))}
              />
            ) : (
              <Button
                size="xs"
                variant="light"
                color="grape"
                fullWidth
                onClick={run(() => actions.duplicate('projects'))}
              >
                {t.duplicate}
              </Button>
            )}
          </Card>
          {tab === 'plan' && (
            <Card icon={<TableIcon />} color="green" title={he.workbook.title} description={he.workbook.desc}>
              <Group gap={6} grow>
                <Button size="xs" variant="light" color="green" onClick={run(() => actions.importDemandWorkbook())}>
                  {he.workbook.import}
                </Button>
                <Button size="xs" variant="light" color="green" onClick={run(actions.exportDemandWorkbook)}>
                  {he.workbook.export}
                </Button>
              </Group>
              <Text size="xs" c="dimmed">
                {he.workbook.hint}
              </Text>
            </Card>
          )}
          {apiOnline && <ServerCard opened={opened} tab={tab} actions={actions} run={run} />}
        </SimpleGrid>

        <Divider />
        <Group justify="space-between" gap="sm" wrap="wrap">
          <ActionHeader icon={<ResetIcon />} color="red" size={32} title={t.sectionReset} description={t.resetDesc} />
          <Group gap={6}>
            {tab === 'plan' ? (
              <>
                <Button size="xs" variant="outline" color="red" onClick={run(() => onReset('demand'))}>
                  {t.resetDemand}
                </Button>
                <Button size="xs" variant="outline" color="red" onClick={run(() => onReset('supply'))}>
                  {t.resetSupply}
                </Button>
              </>
            ) : (
              <Button size="xs" variant="outline" color="red" onClick={run(() => onReset('projects'))}>
                {t.reset}
              </Button>
            )}
          </Group>
        </Group>

        <Divider />
        <Group justify="space-between" align="center" gap="sm" wrap="wrap">
          <div>
            <Text size="sm" fw={600}>
              {t.look}
            </Text>
            <Text size="xs" c="dimmed">
              {t.lookDesc}
            </Text>
          </div>
          <SegmentedControl
            size="xs"
            aria-label={t.look}
            value={look}
            onChange={(v) => setLook(v as Look)}
            data={[
              { value: 'flat', label: t.lookFlat },
              { value: 'violet', label: t.lookViolet },
            ]}
          />
        </Group>

        <Divider />
        <Checkbox
          size="xs"
          label={t.demoOption}
          description={apiOnline ? t.demoOptionOnline : t.demoOptionDesc}
          checked={demo}
          onChange={(e) => setDemo(e.currentTarget.checked)}
        />
      </Stack>
    </Modal>
  );
}
