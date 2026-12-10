/**
 * Writes the Zod schemas as JSON Schema (backend/tests/zod-schema.json), so the Python test can verify that the
 * Pydantic models (backend/energy_model/schema.py) match them. Run: npm run schema. The vitest check fails when the file is stale.
 */
import { writeFileSync } from 'node:fs';
import { schemaExport, SCHEMA_EXPORT_PATH } from '../src/schema/export';

writeFileSync(SCHEMA_EXPORT_PATH, JSON.stringify(schemaExport(), null, 2) + '\n');
