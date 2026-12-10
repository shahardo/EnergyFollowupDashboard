import { fileOpen, fileSave, type FileWithHandle } from 'browser-fs-access';
import type { z } from 'zod';
import {
  DemandFileSchema,
  SCHEMA_VERSION,
  ProjectsFileSchema,
  SupplyFileSchema,
  type DemandScenario,
  type ScenarioKind,
  type ProjectsData,
  type SupplyScenario,
} from '../schema';
import { DemandFileSchemaV1, ProjectsFileSchemaV1, SCHEMA_VERSION_V1, SupplyFileSchemaV1 } from '../schema/v1';
import { he } from '../i18n/he';
import { assertFileSize } from './fileLimits';
import { migrateDemandV1, migrateProjectsV1, migrateSupplyV1 } from './migrateV1';

type Handle = FileSystemFileHandle | null;

/** The handle of the last file opened or saved, per kind (Chrome and Edge only). Never stored in localStorage. */
const handles: Record<ScenarioKind, Handle> = { demand: null, supply: null, projects: null };

/** Forgets a kind's file (after a duplicate or a reset), so the next "save" asks where to save. */
export const clearHandle = (kind: ScenarioKind) => {
  handles[kind] = null;
};

/** The user cancelled the file picker (not an error to show). */
export const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

/** The longest file name stem written (the rest is cut). */
const FILE_STEM_MAX = 100;
/** Names Windows reserves (with or without an extension): such a stem gets an underscore in front. */
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * A file name without what file systems refuse: path and wildcard characters, control characters, trailing dots and
 * spaces; at most `FILE_STEM_MAX` characters; a Windows device name (`CON`, `NUL`, ...) gets a `_` prefix.
 * `fallback` when nothing is left.
 */
export function safeFileStem(name: string, fallback = 'export'): string {
  // eslint-disable-next-line no-control-regex
  let stem = name.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/[\\/:*?"<>|]+/g, '-');
  stem = stem.trim().slice(0, FILE_STEM_MAX).replace(/[. ]+$/, '').trim();
  if (!stem) return fallback;
  return WINDOWS_RESERVED.test(stem.split('.')[0]!) ? `_${stem}` : stem;
}

/**
 * Inside an iframe (the claude.ai Artifact, for example) the browser blocks downloads and the File System Access API.
 * There "save" shows the JSON to copy, and "open" uses <input type="file">, which works everywhere.
 */
export const isEmbedded = (() => {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
})();

const extensionOf = (kind: ScenarioKind) => `.${kind}.json`;

/** The suggested file name of a scenario: its name and the kind's extension (such as .demand.json). */
export const safeFileName = (name: string, kind: ScenarioKind) =>
  `${safeFileStem(name, 'scenario')}${extensionOf(kind)}`;

/** The content of a saved file of any kind. */
export type ScenarioData = DemandScenario | SupplyScenario | ProjectsData;

/** The text of a saved file: the envelope (version, kind, save time) and the data, as indented JSON. */
export function serialize(kind: ScenarioKind, data: ScenarioData): string {
  return JSON.stringify({ schema: SCHEMA_VERSION, kind, savedAt: new Date().toISOString(), data }, null, 2);
}

/** "Save" uses the existing handle if there is one; "save as" (saveAs = true) always opens the file picker. */
export async function saveScenario(kind: ScenarioKind, data: ScenarioData, saveAs: boolean): Promise<void> {
  const blob = new Blob([serialize(kind, data)], { type: 'application/json' });
  const handle = await fileSave(
    blob,
    { fileName: safeFileName(data.name, kind), extensions: [extensionOf(kind), '.json'] },
    saveAs ? null : handles[kind],
  );
  handles[kind] = handle ?? null;
}

/** A checked file: its kind and data. */
export type ParsedFile =
  | { kind: 'demand'; data: DemandScenario }
  | { kind: 'supply'; data: SupplyScenario }
  | { kind: 'projects'; data: ProjectsData };

/** A problem with a file (invalid JSON, version or data), with a Hebrew message. */
export class ScenarioFileError extends Error {}

const FILE_SCHEMAS = { demand: DemandFileSchema, supply: SupplyFileSchema, projects: ProjectsFileSchema } as const;
/** The shape every v1 file schema has: when it was saved, and its data (which a migration turns into v2). */
type V1File<D> = z.ZodType<{ savedAt: string; data: D }, z.ZodTypeDef, unknown>;

/** Checks a v1 file with its schema and returns it as a v2 file (SI units). Throws `ScenarioFileError` on a bad file. */
function convertV1<D>(kind: ScenarioKind, file: V1File<D>, migrate: (data: D) => unknown): (json: unknown) => unknown {
  return (json) => {
    const r = file.safeParse(json);
    if (!r.success) throw new ScenarioFileError(describe(r.error));
    return { schema: SCHEMA_VERSION, kind, savedAt: r.data.savedAt, data: migrate(r.data.data) };
  };
}

const V1_CONVERT = {
  demand: convertV1('demand', DemandFileSchemaV1, migrateDemandV1),
  supply: convertV1('supply', SupplyFileSchemaV1, migrateSupplyV1),
  projects: convertV1('projects', ProjectsFileSchemaV1, migrateProjectsV1),
} as const;

/**
 * Checks a file's content with Zod and returns its kind. A v1 file is converted to v2 (SI); the economic data it lacks
 * is filled in later from the preset scenario (upgradeSupply). Throws `ScenarioFileError` with a Hebrew message.
 */
export function parseScenarioText(text: string): ParsedFile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ScenarioFileError(he.files.notJson);
  }
  const kind = (json as { kind?: unknown })?.kind;
  const schema = (json as { schema?: unknown })?.schema;
  // A v1 file (TWh / GW / percent) is converted to v2 (SI) before the check.
  if (schema === SCHEMA_VERSION_V1) {
    if (kind === 'demand' || kind === 'supply' || kind === 'projects') json = V1_CONVERT[kind](json);
  } else if (schema !== SCHEMA_VERSION) {
    throw new ScenarioFileError(he.files.unsupportedVersion(String(schema), SCHEMA_VERSION));
  }
  if (kind === 'demand' || kind === 'supply' || kind === 'projects') {
    const r = FILE_SCHEMAS[kind].safeParse(json);
    if (r.success) return { kind, data: r.data.data } as ParsedFile;
    throw new ScenarioFileError(describe(r.error));
  }
  throw new ScenarioFileError(he.files.unknownKind(String(kind)));
}

/** The message of the first problem found, with its path in the file. */
function describe(error: import('zod').ZodError): string {
  const first = error.issues[0];
  return he.files.invalidFile(first!.path.join('.') || he.files.rootPath, first!.message);
}

/** Reads a scenario file. `rememberHandle = false` for a file loaded for comparison, so "save" keeps saving to the active scenario's file. */
export async function readScenarioFile(file: File | FileWithHandle, rememberHandle = true): Promise<ParsedFile> {
  assertFileSize(file.size);
  const parsed = parseScenarioText(await file.text());
  if (rememberHandle) handles[parsed.kind] = (file as FileWithHandle).handle ?? null;
  return parsed;
}

/** How long after the window regains focus a picker may still deliver its file before it counts as cancelled (ms). */
const PICKER_SETTLE_MS = 1500;

/**
 * A fallback for a browser that fires neither `change` nor `cancel` when the file dialog is dismissed: the window
 * regains focus when the dialog closes, and if nothing was chosen by `delayMs` later, `onCancel` runs. Returns a
 * function that stops the watch (call it when the picker settled). `target` is the window.
 */
export function settleOnFocus(target: EventTarget, onCancel: () => void, delayMs = PICKER_SETTLE_MS): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onFocus = () => {
    clearTimeout(timer);
    timer = setTimeout(onCancel, delayMs);
  };
  target.addEventListener('focus', onFocus);
  return () => {
    clearTimeout(timer);
    target.removeEventListener('focus', onFocus);
  };
}

/** Picks a file through <input type="file">, without the File System Access API. Rejects with an AbortError when cancelled. */
export function pickFileWithInput(accept = '.json,application/json'): Promise<File> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    const stopWatching = settleOnFocus(window, () => reject(new DOMException('Cancelled', 'AbortError')));
    input.addEventListener('change', () => {
      stopWatching();
      const file = input.files?.[0];
      if (file) resolve(file);
      else reject(new DOMException('No file selected', 'AbortError'));
    });
    input.addEventListener('cancel', () => {
      stopWatching();
      reject(new DOMException('Cancelled', 'AbortError'));
    });
    input.click();
  });
}

/** Opens a scenario file: the browser's file picker, or <input type="file"> inside an iframe. */
export async function openScenario(rememberHandle = true): Promise<ParsedFile> {
  if (isEmbedded) return readScenarioFile(await pickFileWithInput(), rememberHandle);
  const file = await fileOpen({
    extensions: ['.json'],
    mimeTypes: ['application/json'],
    description: he.files.pickerDescription,
  });
  return readScenarioFile(file, rememberHandle);
}
