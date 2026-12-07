import { Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { he } from '../../i18n/he';
import { carbonPriceAt } from '../../model/lcoe';
import { toPct, toUsdPerTonne } from '../../model/units';
import { useSupplyStore } from '../../store/supplyStore';
import { useLcoe } from '../../store/useLcoe';
import { fmt } from '../../utils/format';
import { Disclosure } from '../controls/Disclosure';
import { TechnologyTable } from './TechnologyTable';

/**
 * "Model assumptions" on the optimisation tab: a closed-by-default section whose header summarises the carbon price,
 * discount rate and the number of disabled sources, and whose body holds the technology table (LCOE next to the
 * parameters that decide a run).
 */
export function ModelAssumptions() {
  const t = he.assumptions;
  const [opened, setOpened] = useState(false);
  const off = useSupplyStore((s) => s.scenario.sources.filter((x) => !x.enabled).length);
  const { system, baseYear } = useLcoe();
  const carbonPerTonne = toUsdPerTonne(carbonPriceAt(system.carbonPrice, baseYear + 1));
  const carbon = carbonPerTonne === 0 ? t.carbonZero : `$${fmt(carbonPerTonne, 0)}/t`;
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
        <TechnologyTable />
        <Text size="xs" c="dimmed">
          {t.note(carbon, rate)}
        </Text>
      </Stack>
    </Disclosure>
  );
}
