import { Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { he } from '../../i18n/he';
import { carbonSummary } from '../../model/carbonShape';
import { toPct, toUsdPerTonne } from '../../model/units';
import { useSupplyStore } from '../../store/supplyStore';
import { useLcoe } from '../../store/useLcoe';
import { fmt } from '../../utils/format';
import { Disclosure } from '../controls/Disclosure';
import { SystemBox } from './SystemBox';
import { TechnologyTable } from './TechnologyTable';

/**
 * "Model assumptions" on the optimisation tab: a closed-by-default section whose header summarises the carbon price,
 * discount rate and the number of disabled sources, and whose body holds the "system and prices" box (carbon price path,
 * discount rate, reserve factor, fuel prices) and the technology table (LCOE next to the parameters that decide a run).
 */
export function ModelAssumptions() {
  const t = he.assumptions;
  const [opened, setOpened] = useState(false);
  const off = useSupplyStore((s) => s.scenario.sources.filter((x) => !x.enabled).length);
  const { system } = useLcoe();
  const sum = carbonSummary(system.carbonPrice);
  const carbon =
    sum.kind === 'none'
      ? t.carbonZero
      : sum.kind === 'flat'
        ? t.carbonFlat(fmt(toUsdPerTonne(sum.price), 0))
        : t.carbonRising(fmt(toUsdPerTonne(sum.from), 0), fmt(toUsdPerTonne(sum.to), 0));
  const rate = `${fmt(toPct(system.discountRate), 1)}%`;
  return (
    <Disclosure
      label={t.title}
      opened={opened}
      onToggle={() => setOpened((o) => !o)}
      extra={
        <Text span size="xs" c="dimmed" ms="sm">
          {t.summary(carbon, rate, off)}
        </Text>
      }
    >
      <Stack gap="xs" mt="xs">
        <Text size="xs" c="dimmed">
          {t.intro}
        </Text>
        <SystemBox />
        <TechnologyTable />
        <Text size="xs" c="dimmed">
          {t.note(carbon, rate)}
        </Text>
      </Stack>
    </Disclosure>
  );
}
