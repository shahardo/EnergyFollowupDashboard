import { Alert } from '@mantine/core';
import { he } from '../../i18n/he';
import { useLimitedSupply } from '../../store/usePlanSeries';
import { yearRuns } from '../../utils/format';

/**
 * A thin warning in the demand-limited mode, only when the gas build rate leaves the demand uncovered in some years
 * ("חסר היצע ב-2031–2033"); absent otherwise.
 */
export function ShortfallAlert() {
  const limited = useLimitedSupply(true);
  if (!limited || limited.shortfall.length === 0) return null;
  return (
    <Alert color="orange" variant="light" py={6}>
      {he.supplyLimit.shortfall(yearRuns(limited.shortfall.map((x) => x.year)))}
    </Alert>
  );
}
