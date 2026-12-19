import { Group, SegmentedControl, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { PyramidCard } from '../components/trilemma/PyramidCard';
import { TrilemmaCard } from '../components/trilemma/TrilemmaCard';
import { he } from '../i18n/he';
import { DEFAULT_VIEW } from '../model/pyramid';
import { trilemmaHue } from '../model/trilemma';
import { useScoreOf } from '../store/priorityStore';
import { useSupplyStore } from '../store/supplyStore';
import { useUiStore, type TrilemmaView } from '../store/uiStore';

/**
 * The energy trilemma tab: a box for each supply channel (all the sources of the supply scenario, also disabled ones), in the supply board's order.
 * The view (uiStore.trilemmaView, a 2D/3D selector at the left of the title row): 2D = the trilemma triangle, with feasibility as a colour fade;
 * 3D = a pyramid whose height is the feasibility.
 */
export function TrilemmaPage() {
  const sources = useSupplyStore((s) => s.scenario.sources);
  const trilemmaView = useUiStore((s) => s.trilemmaView);
  const setTrilemmaView = useUiStore((s) => s.setTrilemmaView);
  const pyramid = trilemmaView === '3d';
  const scoreFor = useScoreOf();
  const t = he.trilemma;
  // The view direction on the pyramids (rotation and tilt): shared by all the boxes (dragging one turns all of them), not saved
  const [view, setView] = useState(DEFAULT_VIEW);
  return (
    <Stack gap="sm">
      <div>
        <Group justify="space-between" gap="sm" wrap="nowrap">
          <Title order={2} fz="md">
            {pyramid ? t.pyramidTitle : t.title}
          </Title>
          <SegmentedControl
            size="xs"
            aria-label={he.topBar.view}
            value={trilemmaView}
            onChange={(v) => setTrilemmaView(v as TrilemmaView)}
            data={[
              { value: '2d', label: <span title={he.topBar.view2dTitle}>2D</span> },
              { value: '3d', label: <span title={he.topBar.view3dTitle}>3D</span> },
            ]}
          />
        </Group>
        <Text size="xs" c="dimmed">
          {pyramid ? t.pyramidHint : t.hint}
        </Text>
      </div>
      <SimpleGrid cols={{ base: 2, sm: 3, md: 4, lg: 5 }} spacing="sm">
        {sources.map((s, i) => {
          const props = { label: s.label, iconKey: s.key, score: scoreFor(s.key), hue: trilemmaHue(i, sources.length) };
          return pyramid ? (
            <PyramidCard key={s.key} {...props} view={view} onView={setView} />
          ) : (
            <TrilemmaCard key={s.key} {...props} />
          );
        })}
      </SimpleGrid>
      <Text size="xs" c="dimmed">
        {t.sample} {he.sampleData}
      </Text>
    </Stack>
  );
}
