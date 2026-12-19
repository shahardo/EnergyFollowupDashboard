import { Stack } from '@mantine/core';
import { useMemo } from 'react';
import { he } from '../../i18n/he';
import { flattenGroups, iconKeyOfGroup, isExpandable, leafColors, liveChildren, type SeriesGroup } from '../../model/groups';
import { useUiStore } from '../../store/uiStore';
import { DisclosureHandle } from '../controls/Disclosure';
import { GroupCell, SummaryRow } from '../controls/GroupCell';
import { shadesOf } from './palette';

/** The chart bands of `groups` under the shared expand state (`uiStore.expanded`). */
export function useGroupBands(groups: SeriesGroup[]) {
  const expanded = useUiStore((s) => s.expanded);
  return useMemo(() => flattenGroups(groups, new Set(expanded), shadesOf), [groups, expanded]);
}

/**
 * The legend list under a chart that has no parameter panel (priority, optimisation): one line per group, each with a
 * triangle handle when it has more than one item; opening it lists the item names below, indented, in the shades the
 * chart uses. Toggles the same shared expand state as the panels on the planning tabs. HTML outside the chart canvas,
 * so it isn't in the PNG.
 */
export function GroupToggles({ groups }: { groups: SeriesGroup[] }) {
  const expanded = useUiStore((s) => s.expanded);
  const toggle = useUiStore((s) => s.toggleExpanded);
  const list = groups.filter((g) => liveChildren(g).length > 0);
  if (!list.length) return null;
  return (
    <Stack gap={0} mt={8} role="group" aria-label={he.groups.togglesLabel}>
      {list.map((g) => {
        const expandable = isExpandable(g);
        const opened = expandable && expanded.includes(g.key);
        const colors = leafColors(g, shadesOf);
        return (
          <GroupCell
            key={g.key}
            opened={opened}
            head={
              <SummaryRow
                leading={
                  <DisclosureHandle
                    opened={opened}
                    onToggle={() => toggle(g.key)}
                    label={he.groups.expand(g.name)}
                    expandable={expandable}
                  />
                }
                color={g.color}
                iconKey={iconKeyOfGroup(g.key)}
                label={g.name}
              />
            }
          >
            {expandable &&
              g.children.map((c, i) =>
                liveChildren(g).includes(c) ? <SummaryRow key={c.key} color={colors[i]!} iconKey={c.key} label={c.name} /> : null,
              )}
          </GroupCell>
        );
      })}
    </Stack>
  );
}
