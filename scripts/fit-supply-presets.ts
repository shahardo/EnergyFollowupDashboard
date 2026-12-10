/**
 * בונה את תשעת תרחישי ההיצע המוכנים: לכל תרחיש ביקוש (נמוך / בינוני / גבוה) ולכל מדיניות
 * (ייחוס / מוצהרת / נבחנת), לוקח את תבנית המדיניות (src/data/policies/), כותב את מקורות הכללים לפי
 * כללי התכנון של המדיניות (planPresets: PV שדות / גגות / אגרו-סולאר, יבוא חשמל, גיאותרמיה, היתוך), והגז
 * משלים את מה שנשאר, כך שהביקוש נטו מסופק (אנרגיה ושיא) בכל שנה. שאר המקורות נשארים כמו בתבנית.
 * הרצה: npm run fit:supply  → כותב src/data/scenarios/supply-<demand>-<policy>.json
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

/** כמה מכסים בשנה הגרועה ביותר (אנרגיה, שיא), באחוזים. */
function worstCoverage(d: DemandSeries, s: SupplyScenario) {
  const { gap } = computeSeries(d, s);
  const e = gap.reduce((a, g) => (g.coverage < a.coverage ? g : a));
  const p = gap.reduce((a, g) => (g.peakCoverage < a.peakCoverage ? g : a));
  return { energy: e.coverage * 100, energyYear: e.year, peak: p.peakCoverage * 100, peakYear: p.year };
}

/** שורת JSON אחת בעיצוב הקבצים: רווח אחרי פסיקים ונקודתיים. */
function fmtLine(item: unknown) {
  return JSON.stringify(item).replace(/,"/g, ', "').replace(/":/g, '": ').replace(/\},\{/g, '}, {');
}

/** כותב תרחיש היצע כקובץ שמור: שדה בכל שורה, ומקור בכל שורה. */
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

// הסקריפט לא מייצא דבר: הוא נועד רק להרצה (ייבוא שלו היה כותב את קובצי התרחישים).
main();
