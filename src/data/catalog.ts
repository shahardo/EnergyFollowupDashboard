/**
 * The shared catalogue (catalog.json): every sector, sub-sector and source of the dashboard, and its id in the OSeMOSYS model built from the dashboard's data
 * (a demand commodity per sector, a technology per source). The (Python) server reads the same file too.
 */
import { z } from 'zod';
import { SupplySourceSchema, TrilemmaScoreSchema, type SupplySource } from '../schema';
import catalogJson from './catalog.json';

const SplitSchema = z.object({ elec: z.number(), fuels: z.number(), gas: z.number() });
const KindSchema = z.enum(['fixed', 'heatCool', 'industrialHeat', 'transport']);
const SubSchema = z.object({
  key: z.string(),
  commodity: z.string(),
  /** The sub-sector's own end-use kind (default: its sector's). */
  kind: KindSchema.optional(),
  elecShare: z.number(),
  fuelShare: z.number(),
});
const SectorSchema = z.object({
  key: z.string(),
  commodity: z.string().optional(),
  /** A sector split from another sector (heating and cooling, industrial heat): the original sector and the part that moved. */
  parent: z.string().optional(),
  split: SplitSchema.optional(),
  /** The end-use kind (energySystem.json): fixed = no switching between carriers; the others: the model chooses the mix. */
  kind: KindSchema,
  subSectors: z.array(SubSchema).optional(),
});
const SourceSchema = z.object({
  key: z.string(),
  /** The technology in the model. */
  technology: z.string(),
  /** What it produces (default: electricity); none = storage, which only contributes available power. */
  output: z.enum(['Electricity', 'Hydrogen', 'none']).optional(),
  /** The display category that groups the source in charts and panels (one of `sourceCategories`). */
  category: z.string(),
  /**
   * The channel's static scenario fields (label, renewable, CF, credit, economics, start years): every scenario source
   * starts from them, so a policy template lists only what it varies (enabled, capacity, retireYear, maxPower).
   */
  defaults: SupplySourceSchema.omit({ key: true, enabled: true, capacity: true }).partial(),
  /** The channel's sample trilemma scores and feasibility (editable in the priority tab). */
  trilemma: TrilemmaScoreSchema,
  /** The channel's sample maximum total power in Israel by 2050 (GW; null = none). */
  potentialGW: z.number().nonnegative().nullable(),
});
const CatalogSchema = z.object({
  sectors: z.array(SectorSchema),
  /** The supply categories, in display order. */
  sourceCategories: z.array(z.string()),
  sources: z.array(SourceSchema),
});

/** A sector in the catalogue. */
export type CatalogSector = z.infer<typeof SectorSchema>;
/** A source in the catalogue. */
export type CatalogSource = z.infer<typeof SourceSchema>;

/** The catalogue, checked on load. */
export const catalog = CatalogSchema.parse(catalogJson);

/** The sectors split from another sector, with the part that moved from each carrier. */
export const splitSectors = catalog.sectors.filter(
  (s): s is CatalogSector & { parent: string; split: z.infer<typeof SplitSchema> } => !!s.parent && !!s.split,
);

const defaultsBySource = new Map(catalog.sources.map((s) => [s.key, s.defaults]));
/**
 * A policy-template source with the channel's static fields filled in from the catalogue (the template's own fields win):
 * the full source, ready for `SupplySourceSchema`. A key the catalogue doesn't know is returned as it is.
 */
export const withChannelDefaults = <T extends { key: string }>(source: T): T & Partial<SupplySource> => ({
  ...defaultsBySource.get(source.key),
  ...source,
});

/** The supply categories in display order, each with its sources in catalogue order. */
export const sourceCategories: { key: string; sources: string[] }[] = catalog.sourceCategories.map((key) => ({
  key,
  sources: catalog.sources.filter((s) => s.category === key).map((s) => s.key),
}));

const categoryBySource = new Map(catalog.sources.map((s) => [s.key, s.category]));
/** The category of a source key; an unknown key is its own category. */
export const categoryOf = (sourceKey: string) => categoryBySource.get(sourceKey) ?? sourceKey;

const parentBySector = new Map(catalog.sectors.map((s) => [s.key, s.parent ?? s.key]));
/** The top-level sector of a sector key (a split sector's parent); an unknown key is its own top level. */
export const topSectorOf = (sectorKey: string) => parentBySector.get(sectorKey) ?? sectorKey;

/** The catalogue sector whose demand commodity (or one of whose sub-sectors' commodity) is `commodity`. */
export const sectorOfCommodity = (commodity: string): string | undefined =>
  catalog.sectors.find((s) => s.commodity === commodity || s.subSectors?.some((x) => x.commodity === commodity))?.key;
