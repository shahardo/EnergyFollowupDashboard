/** The ready-made scenarios (sample values), as loaded from the JSON files and checked on load. */
import {
  DemandFileSchema,
  DemandPresetSchema,
  ProjectsFileSchema,
  SupplyFileSchema,
  SupplyPresetSchema,
  type DemandPreset,
  type DemandScenario,
  type SupplyPreset,
  type SupplyScenario,
} from '../schema';
import projectsJson from './baseline-projects.json';
import demandHigh from './scenarios/demand-high.json';
import demandLow from './scenarios/demand-low.json';
import demandMedium from './scenarios/demand-medium.json';
import supplyHighDeclared from './scenarios/supply-high-declared.json';
import supplyHighReference from './scenarios/supply-high-reference.json';
import supplyHighTested from './scenarios/supply-high-tested.json';
import supplyLowDeclared from './scenarios/supply-low-declared.json';
import supplyLowReference from './scenarios/supply-low-reference.json';
import supplyLowTested from './scenarios/supply-low-tested.json';
import supplyMediumDeclared from './scenarios/supply-medium-declared.json';
import supplyMediumReference from './scenarios/supply-medium-reference.json';
import supplyMediumTested from './scenarios/supply-medium-tested.json';

/** The order of the scenarios in the menu. */
export const DEMAND_PRESETS: readonly DemandPreset[] = DemandPresetSchema.options;
/** The order of the supply policies in the menu. */
export const SUPPLY_PRESETS: readonly SupplyPreset[] = SupplyPresetSchema.options;

/** Sample values only. They must be verified against official sources before relying on them. */
export const demandPresets: Record<DemandPreset, DemandScenario> = {
  low: DemandFileSchema.parse(demandLow).data,
  medium: DemandFileSchema.parse(demandMedium).data,
  high: DemandFileSchema.parse(demandHigh).data,
};

const supply = (json: unknown) => SupplyFileSchema.parse(json).data;
/**
 * The supply scenarios: for each demand scenario, three policies fitted to it so that demand is met in every year.
 * Built from the templates in src/data/policies/ with `npm run fit:supply`.
 */
export const supplyPresets: Record<DemandPreset, Record<SupplyPreset, SupplyScenario>> = {
  low: { reference: supply(supplyLowReference), declared: supply(supplyLowDeclared), tested: supply(supplyLowTested) },
  medium: {
    reference: supply(supplyMediumReference),
    declared: supply(supplyMediumDeclared),
    tested: supply(supplyMediumTested),
  },
  high: {
    reference: supply(supplyHighReference),
    declared: supply(supplyHighDeclared),
    tested: supply(supplyHighTested),
  },
};

/** The default scenarios, and also the full list of sectors and sources (for updating old scenarios). */
export const DEFAULT_DEMAND_PRESET: DemandPreset = 'medium';
export const DEFAULT_SUPPLY_PRESET: SupplyPreset = 'declared';
export const baselineDemand = demandPresets[DEFAULT_DEMAND_PRESET];
export const baselineSupply = supplyPresets[DEFAULT_DEMAND_PRESET][DEFAULT_SUPPLY_PRESET];
/** The sample tasks of the tracking Gantt (fictional). */
export const baselineProjects = ProjectsFileSchema.parse(projectsJson).data;
