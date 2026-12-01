import type { DemandScenario, SectorDemand, SubSector } from '../schema';
import { baselineDemand } from './baseline';
import { splitSectors } from './catalog';
import { mergeByBaseline } from './mergeByBaseline';

/** עיגול ל-J שלם (כדי שהחלקים יהיו מספרים נקיים בקובץ). */
const rJ = (x: number) => Math.round(x);

/**
 * מגזרים שפוצלו (חימום וקירור, חום תעשייתי) ושחסרים בתרחיש: נלקחים מהמגזר המקורי של התרחיש עצמו, בחלקים
 * שבקטלוג (חשמל, דלקים, גז), ואותו חלק יורד מהמקורי. כך סך הביקוש של תרחיש ישן לא משתנה.
 */
function splitMissing(sectors: SectorDemand[], base: DemandScenario): SectorDemand[] {
  let out = sectors;
  for (const c of splitSectors) {
    const parent = out.find((s) => s.key === c.parent);
    if (out.some((s) => s.key === c.key) || !parent) continue;
    const label = base.sectors.find((s) => s.key === c.key)?.label ?? c.key;
    const take = rJ(parent.baseEnergy * c.split.elec);
    const ne = parent.nonElectric;
    const neTake = ne && { fuels: rJ(ne.fuels * c.split.fuels), gas: rJ(ne.gas * c.split.gas) };
    const { subSectors: _s, nonElectric: _n, ...rest } = parent;
    void _s;
    void _n;
    const heat: SectorDemand = {
      ...rest,
      key: c.key,
      label,
      baseEnergy: take,
      ...(ne && neTake ? { nonElectric: { ...ne, fuels: neTake.fuels, gas: neTake.gas } } : {}),
    };
    const reduced: SectorDemand = {
      ...parent,
      baseEnergy: parent.baseEnergy - take,
      ...(ne && neTake
        ? { nonElectric: { ...ne, fuels: ne.fuels - neTake.fuels, gas: ne.gas - neTake.gas } }
        : {}),
    };
    out = [...out.map((s) => (s === parent ? reduced : s)), heat];
  }
  if (out === sectors) return sectors;
  // סדר הבסיס (מיון יציב; מגזרים שלא מוכרים לבסיס נשארים בסוף).
  const rank = new Map(base.sectors.map((s, i) => [s.key, i]));
  const at = (k: string) => rank.get(k) ?? Infinity;
  return out
    .map((x, i) => ({ x, i }))
    .sort((a, b) => at(a.x.key) - at(b.x.key) || a.i - b.i)
    .map(({ x }) => x);
}

/** תוויות ישנות של מגזרים שהוחלפו בתווית הבסיס. */
const LEGACY_LABELS: Record<string, string[]> = { transport: ['תחבורה (חשמול)', 'תחבורה (חשמל)'] };

/** מגזר מגרסה קודמת: תווית ישנה מוחלפת, וביקוש שאינו חשמל (אם חסר) מגיע מהבסיס. */
function upgradeSector(s: SectorDemand, base: SectorDemand | undefined): SectorDemand {
  if (!base) return s;
  const relabel = LEGACY_LABELS[s.key]?.includes(s.label) && s.label !== base.label;
  const addNonElectric = s.nonElectric === undefined && base.nonElectric !== undefined;
  // Sub-sectors come without the base's yearly series: the sector keeps its own (parametric) demand.
  const plainSubs = (subs: SubSector[]) => subs.map(({ series: _s, ...x }) => (void _s, structuredClone(x)));
  const addSubs = s.subSectors === undefined && base.subSectors !== undefined;
  // Sub-sectors added to the base later (aviation, shipping) join an older list with zero shares: totals don't change.
  const newSubs =
    s.subSectors && base.subSectors ? base.subSectors.filter((b) => !s.subSectors!.some((x) => x.key === b.key)) : [];
  if (!relabel && !addNonElectric && !addSubs && !newSubs.length) return s;
  return {
    ...s,
    ...(relabel ? { label: base.label } : {}),
    ...(addNonElectric ? { nonElectric: { ...base.nonElectric! } } : {}),
    ...(addSubs ? { subSectors: plainSubs(base.subSectors!) } : {}),
    ...(newSubs.length
      ? {
          subSectors: [
            ...s.subSectors!,
            ...plainSubs(newSubs).map((x) => ({ ...x, elecShare: 0, fuelShare: 0, ...(s.series ? { series: [{ year: s.series[0].year, electricity: 0, fuels: 0, gas: 0 }] } : {}) })),
          ],
        }
      : {}),
  };
}

/**
 * מעדכן תרחיש ביקוש מגרסה קודמת: מגזרים שחסרים (למשל "רשות פלסטינית") נוספים בערכי הבסיס,
 * וסדר המגזרים הוא סדר הבסיס (מגזרים שלא מוכרים לבסיס נשארים בסוף).
 * תרחיש בלי measures מקבל את ההתייעלות והחיסכון של הבסיס; תרחיש עם ערכים מפורשים שומר אותם.
 * מגזר בלי nonElectric מקבל את של הבסיס, ותווית ישנה ("תחבורה (חשמול)") מוחלפת בתווית הבסיס.
 * מגזרי החימום והקירור והחום התעשייתי שחסרים מפוצלים מהמגזר המקורי (הסך לא משתנה), ותחבורה בלי תתי-מגזרים
 * מקבלת את חמשת תתי-המגזרים של הבסיס.
 * `base` הוא התרחיש המוכן שממנו משלימים (ברירת המחדל: ביקוש בינוני).
 * תרחיש שכבר מעודכן חוזר כמו שהוא.
 */
export function upgradeDemand(scenario: DemandScenario, base: DemandScenario = baselineDemand): DemandScenario {
  const merged = mergeByBaseline(splitMissing(scenario.sectors, base), base.sectors);
  const byKey = new Map(base.sectors.map((s) => [s.key, s]));
  const upgraded = merged.map((s) => upgradeSector(s, byKey.get(s.key)));
  const sectors = upgraded.every((s, i) => s === merged[i]) ? merged : upgraded;
  const needMeasures = scenario.measures === undefined && base.measures !== undefined;
  if (sectors === scenario.sectors && !needMeasures) return scenario;
  return {
    ...scenario,
    sectors,
    ...(needMeasures ? { measures: { ...base.measures! } } : {}),
  };
}
