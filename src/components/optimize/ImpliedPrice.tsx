import { Group, Paper, Text, Tooltip } from '@mantine/core';
import type { RunResult } from '../../api/client';
import { he } from '../../i18n/he';
import { toUsdPerTonne } from '../../model/units';
import { fmt } from '../../utils/format';

/** Prices at or below this ($/kg, a tenth of a cent a tonne) count as "no price needed". */
const NO_PRICE = 1e-6;
/** The yearly list shows every 5th year of the run (counted from its first), and always the horizon. */
const STEP = 5;

/**
 * The carbon price that gives a run its emissions target, under the emissions chart: the horizon-year price large and the
 * price of every 5th year after it. The price is the marginal cost of the target (the dual of its cap): what one more
 * tonne of reduction costs, so a carbon price of that size makes the model meet the target on its own. It never exceeds
 * the carbon-removal price while removal is unlimited, and is 0 when the target needs no price.
 */
export function ImpliedPrice({ target }: { target: NonNullable<RunResult['emissionTarget']> }) {
  const t = he.optimize.impliedPrice;
  const prices = target.impliedPrice;
  const last = prices[prices.length - 1];
  if (!last) return null;
  const first = prices[0]!.year;
  const shown = prices.filter((p) => (p.year - first) % STEP === 0 || p === last);
  const free = prices.every((p) => p.price <= NO_PRICE);
  const usd = (perKg: number) => fmt(toUsdPerTonne(perKg), 0);
  return (
    <Tooltip label={t.note} multiline w={320} withArrow>
      <Paper withBorder radius="md" p="xs" bg="var(--surface-sunken)" data-testid="implied-price">
        <Group gap="md" align="baseline" wrap="wrap">
          <Text size="sm" fw={600}>
            {t.title}
          </Text>
          {free ? (
            <Text size="sm">{t.free}</Text>
          ) : (
            <Text size="lg" fw={700} style={{ direction: 'ltr' }}>
              {t.atYear(last.year, usd(last.price))}
            </Text>
          )}
          {!free && (
            <Group gap="xs" wrap="wrap" aria-label={t.path}>
              {shown.map((p) => (
                <Text key={p.year} size="xs" c="dimmed" style={{ direction: 'ltr' }}>
                  {p.year}: ${usd(p.price)}
                </Text>
              ))}
            </Group>
          )}
        </Group>
      </Paper>
    </Tooltip>
  );
}
