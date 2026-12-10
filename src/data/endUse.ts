/**
 * The OSeMOSYS end-use technology of each demand sector: the defaults of its kind (energySystem.json `endUse`), which a
 * sector's own `endUse` overrides (schema EndUseSpec) replace field by field.
 */
import { z } from 'zod';
import { EndUseSpecSchema, type EndUseSpec, type SectorDemand } from '../schema';
import { catalog } from './catalog';
import energySystem from './energySystem.json';

/** The carriers of final energy, in display order. */
export const END_USE_CARRIERS = ['electricity', 'fuels', 'gas'] as const;
/** A final-energy carrier. */
export type EndUseCarrier = (typeof END_USE_CARRIERS)[number];

const KindSchema = z.object({
  switching: z.boolean(),
  electricity: EndUseSpecSchema,
  fuels: EndUseSpecSchema,
  gas: EndUseSpecSchema,
});
/** The sector kinds' end-use data from energySystem.json, checked when the app loads (the file also holds `$comment` strings). */
const kinds = z.record(z.string(), KindSchema).parse(Object.fromEntries(Object.entries(energySystem.endUse).filter(([, v]) => typeof v === 'object')));

/**
 * The end-use defaults of a sector's kind, or undefined for a sector the catalogue doesn't know or whose kind has no
 * carrier switching (the model holds each carrier at the dashboard's value, so its cost parameters don't matter).
 */
export function endUseDefaults(sectorKey: string): Record<EndUseCarrier, EndUseSpec> | undefined {
  const kind = catalog.sectors.find((s) => s.key === sectorKey)?.kind;
  const spec = kind ? kinds[kind] : undefined;
  return spec?.switching ? spec : undefined;
}

/** The SI value to store for a field typed by the user: a positive efficiency, a CF in (0, 1], a whole life, a cost >= 0. */
export function endUseValue(field: keyof EndUseSpec, v: number): number {
  if (field === 'operatingLife') return Math.max(1, Math.round(v));
  if (field === 'efficiency') return Math.max(1e-6, v);
  if (field === 'capacityFactor') return Math.min(1, Math.max(1e-6, v));
  return Math.max(0, v);
}

/** A sector's `endUse` with one field changed (undefined clears it); an emptied carrier, and an empty `endUse`, are dropped. */
export function withEndUse(
  endUse: SectorDemand['endUse'],
  carrier: EndUseCarrier,
  field: keyof EndUseSpec,
  value: number | undefined,
): SectorDemand['endUse'] {
  const spec = Object.fromEntries(
    Object.entries({ ...endUse?.[carrier], [field]: value }).filter(([, v]) => v !== undefined),
  ) as EndUseSpec;
  const next = { ...endUse, [carrier]: Object.keys(spec).length ? spec : undefined };
  const kept = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined));
  return Object.keys(kept).length ? kept : undefined;
}
