/** The Zod schemas as JSON Schema, for comparison with the server's Pydantic models. Not used in the UI. */
import { z } from 'zod';
import {
  DemandScenarioSchema,
  ProjectsDataSchema,
  SupplyScenarioSchema,
  SystemOverridesSchema,
  TrilemmaScoreSchema,
} from './index';

/** The file's location. */
export const SCHEMA_EXPORT_PATH = 'backend/tests/zod-schema.json';

/** Zod 4 gives every `.int()` the safe-integer range as bounds; Pydantic has no such bound, so they are left out. */
const dropSafeIntBounds = (node: unknown): unknown => {
  if (Array.isArray(node)) return node.map(dropSafeIntBounds);
  if (typeof node !== 'object' || node === null) return node;
  return Object.fromEntries(
    Object.entries(node)
      .filter(([k, v]) => !((k === 'minimum' && v === Number.MIN_SAFE_INTEGER) || (k === 'maximum' && v === Number.MAX_SAFE_INTEGER)))
      .map(([k, v]) => [k, dropSafeIntBounds(v)]),
  );
};

/** Zod's JSON Schema output for one schema: draft-07, every object spelled out in place (no `$ref`). */
const toJson = (schema: z.ZodType) =>
  dropSafeIntBounds(z.toJSONSchema(schema, { target: 'draft-7', io: 'input', reused: 'inline', unrepresentable: 'any' }));

/** The main schemas, without $ref (every object is spelled out in place). */
export const schemaExport = () => ({
  DemandScenario: toJson(DemandScenarioSchema),
  SupplyScenario: toJson(SupplyScenarioSchema),
  ProjectsData: toJson(ProjectsDataSchema),
  SystemOverrides: toJson(SystemOverridesSchema),
  TrilemmaScore: toJson(TrilemmaScoreSchema),
});
