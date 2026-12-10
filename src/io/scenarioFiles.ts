import { fileOpen, fileSave, type FileWithHandle } from 'browser-fs-access';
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
import { assertFileSize } from './fileLimits';
import { migrateDemandV1, migrateProjectsV1, migrateSupplyV1 } from './migrateV1';

type Handle = FileSystemFileHandle | null;

/** ה-handle של הקובץ האחרון שנפתח או נשמר, לכל סוג. רק בכרום ובאדג'. לא נשמר ב-localStorage. */
const handles: Record<ScenarioKind, Handle> = { demand: null, supply: null, projects: null };

/** שוכח את הקובץ של סוג מסוים (אחרי שכפול או איפוס), כך ש"שמור" הבא ישאל איפה לשמור. */
export const clearHandle = (kind: ScenarioKind) => {
  handles[kind] = null;
};

/** ביטול של המשתמש בבוחר קבצים (לא שגיאה שצריך להציג). */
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
  return WINDOWS_RESERVED.test(stem.split('.')[0]) ? `_${stem}` : stem;
}

/**
 * בתוך iframe (למשל כ-Artifact ב-claude.ai) הדפדפן חוסם הורדות ואת File System Access API.
 * שם "שמור" מציג את ה-JSON להעתקה, ו"פתח" משתמש ב-<input type="file">, שעובד בכל מקום.
 */
export const isEmbedded = (() => {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
})();

const extensionOf = (kind: ScenarioKind) => `.${kind}.json`;

/** שם הקובץ המוצע לשמירת תרחיש: השם שלו והסיומת של הסוג (למשל ‎.demand.json). */
export const safeFileName = (name: string, kind: ScenarioKind) =>
  `${safeFileStem(name, 'scenario')}${extensionOf(kind)}`;

/** התוכן של קובץ שמור מכל סוג. */
export type ScenarioData = DemandScenario | SupplyScenario | ProjectsData;

/** הטקסט של קובץ שמור: המעטפת (גרסה, סוג, זמן שמירה) והנתונים, JSON מעוצב. */
export function serialize(kind: ScenarioKind, data: ScenarioData): string {
  return JSON.stringify({ schema: SCHEMA_VERSION, kind, savedAt: new Date().toISOString(), data }, null, 2);
}

/** "שמור" משתמש ב-handle הקיים אם יש; "שמור בשם" (saveAs = true) תמיד פותח בוחר קבצים. */
export async function saveScenario(kind: ScenarioKind, data: ScenarioData, saveAs: boolean): Promise<void> {
  const blob = new Blob([serialize(kind, data)], { type: 'application/json' });
  const handle = await fileSave(
    blob,
    { fileName: safeFileName(data.name, kind), extensions: [extensionOf(kind), '.json'] },
    saveAs ? null : handles[kind],
  );
  handles[kind] = handle ?? null;
}

/** קובץ שנבדק: הסוג והנתונים. */
export type ParsedFile =
  | { kind: 'demand'; data: DemandScenario }
  | { kind: 'supply'; data: SupplyScenario }
  | { kind: 'projects'; data: ProjectsData };

/** שגיאה בקובץ (JSON לא תקין, גרסה או נתונים), עם הודעה בעברית. */
export class ScenarioFileError extends Error {}

const FILE_SCHEMAS = { demand: DemandFileSchema, supply: SupplyFileSchema, projects: ProjectsFileSchema } as const;
const V1_SCHEMAS = { demand: DemandFileSchemaV1, supply: SupplyFileSchemaV1, projects: ProjectsFileSchemaV1 } as const;
const V1_MIGRATE = { demand: migrateDemandV1, supply: migrateSupplyV1, projects: migrateProjectsV1 } as const;

/**
 * בודק את תוכן הקובץ עם Zod ומחזיר את סוגו. קובץ v1 מומר ל-v2 (SI); הנתונים הכלכליים החסרים בו
 * מושלמים אחר כך מהתרחיש המוכן (upgradeSupply). זורק ScenarioFileError עם הודעה בעברית.
 */
export function parseScenarioText(text: string): ParsedFile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ScenarioFileError('הקובץ אינו JSON תקין.');
  }
  const kind = (json as { kind?: unknown })?.kind;
  const schema = (json as { schema?: unknown })?.schema;
  // קובץ מפורמט v1 (TWh / GW / אחוזים) מומר ל-v2 (SI) לפני הבדיקה.
  if (schema === SCHEMA_VERSION_V1) {
    if (kind === 'demand' || kind === 'supply' || kind === 'projects') {
      const r = V1_SCHEMAS[kind].safeParse(json);
      if (!r.success) throw new ScenarioFileError(describe(r.error));
      json = { schema: SCHEMA_VERSION, kind, savedAt: r.data.savedAt, data: V1_MIGRATE[kind](r.data.data as never) };
    }
  } else if (schema !== SCHEMA_VERSION) {
    throw new ScenarioFileError(`גרסת הקובץ לא נתמכת (${String(schema)}). הגרסה הנתמכת: ${SCHEMA_VERSION}.`);
  }
  if (kind === 'demand' || kind === 'supply' || kind === 'projects') {
    const r = FILE_SCHEMAS[kind].safeParse(json);
    if (r.success) return { kind, data: r.data.data } as ParsedFile;
    throw new ScenarioFileError(describe(r.error));
  }
  throw new ScenarioFileError(`סוג קובץ לא מוכר: ${String(kind)}. צפוי demand, supply או projects.`);
}

/** ההודעה של הבעיה הראשונה שנמצאה, עם הנתיב שלה בקובץ. */
function describe(error: import('zod').ZodError): string {
  const first = error.issues[0];
  return `הקובץ לא תקין: ${first.path.join('.') || '(שורש)'}: ${first.message}`;
}

/** rememberHandle = false כשטוענים קובץ להשוואה, כדי ש"שמור" ימשיך לשמור לקובץ של התרחיש הפעיל. */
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

/** פותח קובץ תרחיש: בוחר הקבצים של הדפדפן, או <input type="file"> בתוך iframe. */
export async function openScenario(rememberHandle = true): Promise<ParsedFile> {
  if (isEmbedded) return readScenarioFile(await pickFileWithInput(), rememberHandle);
  const file = await fileOpen({
    extensions: ['.json'],
    mimeTypes: ['application/json'],
    description: 'קובץ תרחיש',
  });
  return readScenarioFile(file, rememberHandle);
}
