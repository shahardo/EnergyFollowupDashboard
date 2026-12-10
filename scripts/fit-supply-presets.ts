/**
 * Builds the nine ready-made supply scenarios: for every demand scenario (low / medium / high) and every policy
 * (reference / declared / tested) it takes the policy template (src/data/policies/), writes the rule sources from the
 * policy's plan rules (planPresets: PV fields / rooftop / agro-PV, electricity import, geothermal, fusion), and gas
 * fills the rest, so that net demand is met (energy and peak) in every year. The other sources stay as in the template.
 * Run: npm run fit:supply  → writes src/data/scenarios/supply-<demand>-<policy>.json
 */
import { readFileSync, writeFileSync } from 'node:fs';
import presetNames from '../src/data/presetNames.json';
import { withChannelDefaults } from '../src/data/catalog';
import { HISTORY_UNTIL } from '../src/data/history';
import { planPresets, withPlanParams } from '../src/data/scenarioPlan';
import { applyRules } from '../src/model/scenarioPlan';
import { computeDemandSeries, computeSeries, type DemandSeries } from '../src/model/series';
import {
  DemandFileSchema,
  DemandPresetSchema,
  SupplyFileSchema,
  SupplyPresetSchema,
  type SupplyScenario,
} from '../src/schema';

const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));

/** Coverage in the worst year (energy, peak), in percent. */
function worstCoverage(d: DemandSeries, s: SupplyScenario) {
  const { gap } = computeSeries(d, s);
  const e = gap.reduce((a, g) => (g.coverage < a.coverage ? g : a));
  const p = gap.reduce((a, g) => (g.peakCoverage < a.peakCoverage ? g : a));
  return { energy: e.coverage * 100, energyYear: e.year, peak: p.peakCoverage * 100, peakYear: p.year };
}

/** One JSON line in the files' format: a space after commas and colons. */
function fmtLine(item: unknown) {
  return JSON.stringify(item).replace(/,"/g, ', "').replace(/":/g, '": ').replace(/\},\{/g, '}, {');
}

/** Writes a supply scenario as a saved file: one field per line, and one source per line. */
function write(path: string, s: SupplyScenario) {
  const { sources, ...head } = s;
  const lines = Object.entries(head).map(([k, v]) => `    ${JSON.stringify(k)}: ${fmtLine(v)},`);
  const out = [
    '{',
    '  "schema": "energy-dashboard/v2",',
    '  "kind": "supply",',
    `  "savedAt": "${presetNames.savedAt}",`,
    '  "data": {',
    ...lines,
    '    "sources": [',
    sources.map((x) => '      ' + fmtLine(x)).join(',\n'),
    '    ]',
    '  }',
    '}',
    '',
  ].join('\n');
  writeFileSync(path, out);
}

function main() {
  for (const dp of DemandPresetSchema.options) {
    const demand = computeDemandSeries(DemandFileSchema.parse(read(`src/data/scenarios/demand-${dp}.json`)).data);
    for (const pp of SupplyPresetSchema.options) {
      // A policy template lists only what the policy varies; the channel's static fields come from the catalogue.
      const file = read(`src/data/policies/supply-${pp}.json`);
      file.data.sources = file.data.sources.map(withChannelDefaults);
      const policy = SupplyFileSchema.parse(file).data;
      const adjusted = applyRules(withPlanParams(policy, planPresets[pp]), demand.totals, { historyUntil: HISTORY_UNTIL });
      const name = `${presetNames.supply[pp]} · ${presetNames.demand[dp]} ${presetNames.sampleSuffix}`;
      const fitted: SupplyScenario = { ...adjusted, id: `preset-supply-${dp}-${pp}`, name, preset: pp, demandPreset: dp };
      write(`src/data/scenarios/supply-${dp}-${pp}.json`, fitted);
      const c = worstCoverage(demand, fitted);
      console.log(
        `${dp}-${pp}: energy ${c.energy.toFixed(1)}% (${c.energyYear})  peak ${c.peak.toFixed(1)}% (${c.peakYear})`,
      );
    }
  }
}

// The script exports nothing: it is only meant to be run (importing it would write the scenario files).
main();
