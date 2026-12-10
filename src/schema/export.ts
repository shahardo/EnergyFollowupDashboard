/** The Zod schemas as JSON Schema, for comparison with the server's Pydantic models. Not used in the UI. */
import { zodToJsonSchema } from 'zod-to-json-schema';
import {
  DemandScenarioSchema,
  ProjectsDataSchema,
  SupplyScenarioSchema,
  SystemOverridesSchema,
  TrilemmaScoreSchema,
} from './index';

/** The file's location. */
export const SCHEMA_EXPORT_PATH = 'backend/tests/zod-schema.json';

/** The main schemas, without $ref (every object is spelled out in place). */
export const schemaExport = () => ({
  DemandScenario: zodToJsonSchema(DemandScenarioSchema, { $refStrategy: 'none' }),
  SupplyScenario: zodToJsonSchema(SupplyScenarioSchema, { $refStrategy: 'none' }),
  ProjectsData: zodToJsonSchema(ProjectsDataSchema, { $refStrategy: 'none' }),
  SystemOverrides: zodToJsonSchema(SystemOverridesSchema, { $refStrategy: 'none' }),
  TrilemmaScore: zodToJsonSchema(TrilemmaScoreSchema, { $refStrategy: 'none' }),
});
