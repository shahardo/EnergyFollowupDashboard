/**
 * Builds the three demand presets from the demand-model workbook (data/demand-model-for-bi.xlsx): every sector and
 * transport sub-sector the workbook covers gets its yearly series (electricity, fuels, gas) for the presets' years;
 * the sectors it doesn't cover (AI / data centres) keep their sample values. Medium is the workbook's gross demand;
 * low and high add a growth adjustment on top (`ADJUST`). Each preset keeps its efficiency / saving measures and the
 * sectors their yearly efficiency rates (`SECTOR_EFFICIENCY`), applied on top of the workbook's values. The catalogue's transport
 * sub-sector shares are set to the workbook's base-year shares.
 *
 * Run: npm run import:demand [-- <path to workbook>]   then `npm run fit:supply` and `npm run goldens`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { applyDemandRows } from '../src/io/demandWorkbook';
import { readDemandWorkbook } from '../src/io/demandWorkbookFile';
import { DemandFileSchema, DemandPresetSchema, type DemandPreset, type DemandScenario } from '../src/schema';

/** Per preset: extra growth (fraction per year, on electricity and on fuels and gas) and the measures. */
const ADJUST: Record<DemandPreset, { growth: number; efficiency: number; saving: number }> = {
  low: { growth: -0.005, efficiency: 0.1, saving: 0.1 },
  medium: { growth: 0, efficiency: 0.07, saving: 0.07 },
  high: { growth: 0.005, efficiency: 0.03, saving: 0.03 },
};

/** Yearly efficiency rate (fraction per year, on electricity) of the sectors that have one; the others get 0. */
const SECTOR_EFFICIENCY: Record<string, number> = {
  residential: 0.005,
  commercial: 0.005,
  industry: 0.003,
  heatCoolResidential: 0.005,
  heatCoolCommercial: 0.005,
  industrialHeat: 0.003,
};

/** The presets' names. */
const NAMES: Record<DemandPreset, string> = {
  low: 'ביקוש נמוך (מודל הביקוש, \u2066−0.5%\u2069 בשנה)',
  medium: 'ביקוש בינוני (מודל הביקוש)',
  high: 'ביקוש גבוה (מודל הביקוש, \u2066+0.5%\u2069 בשנה)',
};

/** Labels of sub-sectors an older preset lacks. */
const LABELS: Record<string, string> = { transportAviation: 'תעופה', transportShipping: 'ספנות' };
/** Sub-sector labels that change to fit the workbook's categories. */
const RELABEL: Record<string, string> = { transportAgri: 'רכב מיוחד וחקלאי' };

/** Rounds shares to 6 digits, moving the rounding residue to the largest one so they still sum to 1. */
function roundShares(values: number[]): number[] {
  const r = values.map((x) => Math.round(x * 1e6) / 1e6);
  const sum = values.reduce((a, b) => a + b, 0);
  if (sum === 0) return r;
  const i = r.indexOf(Math.max(...r));
  r[i] = Math.round((r[i]! + 1 - r.reduce((a, b) => a + b, 0)) * 1e6) / 1e6;
  return r;
}

const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));

/** JSON with every object or array of plain values on one line (like the other data files). */
function pretty(v: unknown, indent = ''): string {
  const flat = (x: unknown) =>
    x === null || typeof x !== 'object' || Object.values(x as object).every((y) => y === null || typeof y !== 'object');
  const line = (x: unknown) => JSON.stringify(x).replace(/,"/g, ', "').replace(/":/g, '": ').replace(/\},\{/g, '}, {');
  if (flat(v)) return line(v);
  const inner = indent + '  ';
  if (Array.isArray(v)) return `[\n${v.map((x) => inner + pretty(x, inner)).join(',\n')}\n${indent}]`;
  const entries = Object.entries(v as object).map(([k, x]) => `${inner}${JSON.stringify(k)}: ${pretty(x, inner)}`);
  return `{\n${entries.join(',\n')}\n${indent}}`;
}

/** Rounds the stored energy to whole joules (clean files) and shares to 6 digits. */
function tidy(s: DemandScenario): DemandScenario {
  const rJ = Math.round;
  const series = (pts: NonNullable<DemandScenario['sectors'][number]['series']>) =>
    pts.map((p) => ({ year: p.year, electricity: rJ(p.electricity), fuels: rJ(p.fuels), gas: rJ(p.gas) }));
  return {
    ...s,
    sectors: s.sectors.map((x) => ({
      ...x,
      baseEnergy: rJ(x.baseEnergy),
      ...(x.nonElectric ? { nonElectric: { ...x.nonElectric, fuels: rJ(x.nonElectric.fuels), gas: rJ(x.nonElectric.gas) } } : {}),
      ...(x.series ? { series: series(x.series) } : {}),
      ...(x.subSectors
        ? (() => {
            const elec = roundShares(x.subSectors.map((y) => y.elecShare));
            const fuel = roundShares(x.subSectors.map((y) => y.fuelShare));
            return {
              subSectors: x.subSectors.map((y, i) => ({
                ...y,
                label: RELABEL[y.key] ?? y.label,
                elecShare: elec[i]!,
                fuelShare: fuel[i]!,
                ...(y.series ? { series: series(y.series) } : {}),
              })),
            };
          })()
        : {}),
    })),
  };
}

async function main() {
  const path = process.argv[2] ?? 'data/demand-model-for-bi.xlsx';
  const workbook = readFileSync(path);
  // A Buffer can be a view into a larger pooled ArrayBuffer: copy exactly its own bytes.
  const bytes = workbook.buffer.slice(workbook.byteOffset, workbook.byteOffset + workbook.byteLength) as ArrayBuffer;
  const { rows, skipped } = await readDemandWorkbook(bytes);
  if (skipped) console.warn(`${skipped} rows without a usable year or value were left out`);
  const catalog = read('src/data/catalog.json');
  const subKeys = Object.fromEntries(
    catalog.sectors.filter((s: { subSectors?: unknown }) => s.subSectors).map((s: { key: string; subSectors: { key: string }[] }) => [s.key, s.subSectors.map((x) => x.key)]),
  );
  for (const p of DemandPresetSchema.options) {
    const file = `src/data/scenarios/demand-${p}.json`;
    const env = DemandFileSchema.parse(read(file));
    const { scenario, report } = applyDemandRows(env.data, rows, LABELS, subKeys);
    const a = ADJUST[p];
    const adjusted: DemandScenario = {
      ...scenario,
      name: NAMES[p],
      measures: { efficiency: a.efficiency, saving: a.saving },
      sectors: scenario.sectors.map((s) =>
        s.series
          ? {
              ...s,
              growthRate: a.growth,
              efficiencyRate: SECTOR_EFFICIENCY[s.key] ?? 0,
              ...(s.nonElectric ? { nonElectric: { ...s.nonElectric, growthRate: a.growth } } : {}),
            }
          : s,
      ),
    };
    const data = tidy(adjusted);
    DemandFileSchema.parse({ ...env, data });
    writeFileSync(file, pretty({ schema: env.schema, kind: env.kind, savedAt: env.savedAt, data }) + '\n');
    console.log(p, 'matched', report.matched.join(' '), '| kept', report.missing.join(' '));
    if (report.unmatched.length) console.log('  unmatched:', report.unmatched.join('; '));
    if (p === 'medium') {
      // The catalogue's sub-sector shares follow the workbook's base year.
      for (const cs of catalog.sectors) {
        const ds = data.sectors.find((x) => x.key === cs.key);
        for (const sub of cs.subSectors ?? []) {
          const d = ds?.subSectors?.find((x) => x.key === sub.key);
          if (d) Object.assign(sub, { elecShare: d.elecShare, fuelShare: d.fuelShare });
        }
      }
    }
  }
  const text = readFileSync('src/data/catalog.json', 'utf8');
  const transport = catalog.sectors.find((s: { key: string }) => s.key === 'transport');
  const line = (x: unknown) => JSON.stringify(x).replace(/,"/g, ', "').replace(/":/g, '": ').replace(/\},\{/g, '}, {');
  const transportLine = /^ {4}\{"key": "transport",.*$/m;
  if (!transportLine.test(text)) throw new Error('catalog.json: the transport sector line was not found, so it was not updated');
  writeFileSync('src/data/catalog.json', text.replace(transportLine, `    ${line(transport)},`));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
