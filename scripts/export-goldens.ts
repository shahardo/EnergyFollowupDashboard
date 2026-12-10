/**
 * Writes the TypeScript engine's reference results for every demand scenario and supply policy pair, so the Python engine
 * (backend/energy_model) is tested against them: backend/tests/goldens/<demand>-<policy>.json.
 * Run: npm run goldens. The vitest check (goldens.test.ts) fails when the files are stale.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { goldenFor, GOLDEN_DIR } from '../src/test-support/goldens';
import { DEMAND_PRESETS, SUPPLY_PRESETS } from '../src/data/baseline';

mkdirSync(GOLDEN_DIR, { recursive: true });
for (const d of DEMAND_PRESETS) {
  for (const p of SUPPLY_PRESETS) {
    writeFileSync(`${GOLDEN_DIR}/${d}-${p}.json`, JSON.stringify(goldenFor(d, p)) + '\n');
    console.log(`${d}-${p}`);
  }
}
