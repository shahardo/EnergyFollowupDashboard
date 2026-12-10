import { toGW, toPct } from '../model/units';
import { Group, MultiSelect, Paper, SegmentedControl, Select, Stack, Text, TextInput } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useCallback, useMemo, useRef, useState } from 'react';
import { ChartCard } from '../components/charts/ChartCard';
import { GanttChart, type GanttSource } from '../components/charts/GanttChart';
import { colorFor, sourceColors } from '../components/charts/palette';
import type { ChartHandle } from '../components/charts/echartsCore';
import { ProjectEditor } from '../components/controls/ProjectEditor';
import { he } from '../i18n/he';
import { projectsCsv } from '../io/csvExport';
import {
  AT_RISK_TOLERANCE,
  ON_TRACK_TOLERANCE,
  PROJECT_STATUSES,
  channelProgress,
  channelTargets,
  projectStatus,
  tasksDueBy,
} from '../model/projects';
import { isRealIsoDate, type Project, type ProjectStatus } from '../schema';
import { useDemandStore } from '../store/demandStore';
import { useProjectsStore } from '../store/projectsStore';
import { useSupplyStore } from '../store/supplyStore';
import { TRACKING_YEARS, useUiStore, type TrackingYear } from '../store/uiStore';

/**
 * The tracking tab: an "as of" date and filters (source, status, owner), the energy-sources Gantt with a KPI box for each
 * source and the reference-year selector, and a task editor that opens on a click on a box.
 */
export function TrackingPage() {
  const data = useProjectsStore((s) => s.data);
  const setAsOf = useProjectsStore((s) => s.setAsOf);
  const upsert = useProjectsStore((s) => s.upsertProject);
  const remove = useProjectsStore((s) => s.deleteProject);
  const supply = useSupplyStore((s) => s.scenario);
  const baseYear = useDemandStore((s) => s.scenario.baseYear);
  const trackingYear = useUiStore((s) => s.trackingYear);
  const setTrackingYear = useUiStore((s) => s.setTrackingYear);
  const chartRef = useRef<ChartHandle>(null);
  const t = he.tracking;

  const [channelFilter, setChannelFilter] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [ownerFilter, setOwnerFilter] = useState<string | null>(null);
  const [editing, setEditing] = useState<Project | null>(null);
  const [asOfDraft, setAsOfDraft] = useState(data.asOf);
  const [prevAsOf, setPrevAsOf] = useState(data.asOf);
  // Synchronise when asOf changes from outside (opening a file, reset).
  if (prevAsOf !== data.asOf) {
    setPrevAsOf(data.asOf);
    setAsOfDraft(data.asOf);
  }

  const sourceIndex = useMemo(() => new Map(supply.sources.map((s, i) => [s.key, i])), [supply.sources]);
  const channelLabels = useMemo(() => new Map(supply.sources.map((s) => [s.key, s.label])), [supply.sources]);
  const channelLabel = useCallback((key: string) => channelLabels.get(key) ?? key, [channelLabels]);
  const channelColor = useCallback(
    (key: string) => colorFor(sourceColors, key, sourceIndex.get(key) ?? 0),
    [sourceIndex],
  );

  const ordered = useMemo(
    () =>
      [...data.projects].sort(
        (a, b) =>
          (sourceIndex.get(a.channel) ?? sourceIndex.size) - (sourceIndex.get(b.channel) ?? sourceIndex.size) || // unknown sources last
          a.plannedStart.localeCompare(b.plannedStart),
      ),
    [data.projects, sourceIndex],
  );
  // The status and owner filters apply to both the task boxes and the KPI boxes, so they match each other.
  const matches = useCallback(
    (p: Project) =>
      (statusFilter.length === 0 || statusFilter.includes(projectStatus(p, data.asOf))) &&
      (!ownerFilter || p.owner === ownerFilter),
    [statusFilter, ownerFilter, data.asOf],
  );
  // All the energy sources of the supply board (also disabled ones) are Gantt rows; the source filter narrows them.
  // Each source's KPI box counts only the tasks planned to end by the reference year, and the target is for that same year.
  const targets = useMemo(() => channelTargets(supply, baseYear, trackingYear), [supply, baseYear, trackingYear]);
  const due = useMemo(
    () => tasksDueBy(data.projects.filter(matches), trackingYear),
    [data.projects, matches, trackingYear],
  );
  const rows = useMemo<GanttSource[]>(
    () =>
      supply.sources
        .filter((s) => channelFilter.length === 0 || channelFilter.includes(s.key))
        .map((s) => {
          const counts = { 'on-track': 0, 'at-risk': 0, delayed: 0 } as Record<ProjectStatus, number>;
          for (const p of due) if (p.channel === s.key) counts[projectStatus(p, data.asOf)]++;
          return {
            key: s.key,
            label: s.label,
            progressPct: ((p) => (p === null ? null : toPct(p)))(channelProgress(due, s.key)),
            counts,
            targetGW: toGW(targets[s.key] ?? 0),
          };
        }),
    [supply.sources, channelFilter, due, targets, data.asOf],
  );
  const filtered = useMemo(
    () => ordered.filter((p) => (channelFilter.length === 0 || channelFilter.includes(p.channel)) && matches(p)),
    [ordered, channelFilter, matches],
  );

  const owners = useMemo(
    () => [...new Set(data.projects.map((p) => p.owner).filter(Boolean))].sort(),
    [data.projects],
  );
  const channelOptions = useMemo(
    () => supply.sources.map((s) => ({ value: s.key, label: s.label })),
    [supply.sources],
  );
  const onSelect = useCallback(
    (id: string) => setEditing(data.projects.find((p) => p.id === id) ?? null),
    [data.projects],
  );

  return (
    <Stack gap="md">
      <Paper withBorder p="sm" radius="md">
        <Group gap="sm" align="flex-end" wrap="wrap">
          <TextInput
            id="as-of"
            type="date"
            label={t.asOf}
            w={160}
            value={asOfDraft}
            onChange={(e) => {
              const v = e.currentTarget.value;
              setAsOfDraft(v);
              if (isRealIsoDate(v)) setAsOf(v);
            }}
          />
          <MultiSelect
            id="filter-channel"
            label={t.channel}
            data={channelOptions}
            value={channelFilter}
            onChange={setChannelFilter}
            clearable
            w={{ base: '100%', sm: 240 }}
          />
          <MultiSelect
            id="filter-status"
            label={t.status}
            data={PROJECT_STATUSES.map((s) => ({ value: s, label: t.statuses[s] }))}
            value={statusFilter}
            onChange={setStatusFilter}
            clearable
            w={{ base: '100%', sm: 220 }}
          />
          <Select
            id="filter-owner"
            label={t.owner}
            placeholder={t.allOwners}
            data={owners}
            value={ownerFilter}
            onChange={setOwnerFilter}
            clearable
            w={{ base: '100%', sm: 180 }}
          />
        </Group>
      </Paper>

      <ChartCard
        title={t.gantt}
        fileStem={`${data.name}-tasks`}
        csv={() => projectsCsv(filtered, data.asOf, channelLabel)}
        toPng={() => chartRef.current?.toPng() ?? null}
        footer={`${t.statusRule(ON_TRACK_TOLERANCE, AT_RISK_TOLERANCE)} ${t.cardHint} ${t.sampleProjects}`}
      >
        {/* The source rows and KPI boxes stay even when no task matches the filter. */}
        {filtered.length === 0 && (
          <Text c="dimmed" ta="center" size="sm" py="xs">
            {t.noProjects}
          </Text>
        )}
        <GanttChart
          ref={chartRef}
          tasks={filtered}
          sources={rows}
          targetYear={trackingYear}
          corner={(narrow) => (
            <Group gap={6} wrap="nowrap" justify={narrow ? 'flex-end' : 'space-between'} w="100%">
              {!narrow && (
                <Text size="xs" c="dimmed">
                  {t.referenceYear}
                </Text>
              )}
              <SegmentedControl
                size="xs"
                aria-label={t.referenceYear}
                title={t.referenceYear}
                value={String(trackingYear)}
                onChange={(v) => setTrackingYear(Number(v) as TrackingYear)}
                data={TRACKING_YEARS.map((y) => String(y))}
              />
            </Group>
          )}
          asOf={data.asOf}
          channelColor={channelColor}
          onSelect={onSelect}
        />
      </ChartCard>

      <ProjectEditor
        project={editing}
        asOf={data.asOf}
        channels={channelOptions}
        onClose={() => setEditing(null)}
        onSave={(p) => {
          upsert(p);
          setEditing(null);
          notifications.show({ color: 'teal', message: he.editor.saved });
        }}
        onDelete={(id) => {
          remove(id);
          setEditing(null);
          notifications.show({ color: 'gray', message: he.editor.deleted });
        }}
      />
    </Stack>
  );
}
