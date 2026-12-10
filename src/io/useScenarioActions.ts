import { notifications } from '@mantine/notifications';
import { useCallback } from 'react';
import { api } from '../api/client';
import { notifyError } from '../utils/notify';
import { he } from '../i18n/he';
import type { ScenarioKind } from '../schema';
import { useCompareStore } from '../store/compareStore';
import { useDemandStore } from '../store/demandStore';
import { useProjectsStore } from '../store/projectsStore';
import { useSupplyStore } from '../store/supplyStore';
import { fileOpen } from 'browser-fs-access';
import { baselineDemand } from '../data/baseline';
import { catalog } from '../data/catalog';
import { toCsv } from './csvExport';
import { DEMAND_COLUMNS, applyDemandRows, demandRows, finishImport } from './demandWorkbook';
import { downloadBlob } from './download';
import { XLSX_MIME } from './xlsx';
import { useExportDialog } from './exportDialog';
import { askReplace } from './replaceConfirm';
import { assertFileSize } from './fileLimits';
import { forgetActive, markActiveSaved, targetSlot, wouldReplaceEdits } from './slots';
import {
  clearHandle,
  isAbort,
  isEmbedded,
  openScenario,
  readScenarioFile,
  safeFileName,
  saveScenario,
  ScenarioFileError,
  parseScenarioText,
  pickFileWithInput,
  safeFileStem,
  serialize,
  type ParsedFile,
  type ScenarioData,
} from './scenarioFiles';

/** The active scenario or project collection of each kind. */
function getData(kind: ScenarioKind): ScenarioData {
  if (kind === 'demand') return useDemandStore.getState().scenario;
  if (kind === 'supply') return useSupplyStore.getState().scenario;
  return useProjectsStore.getState().data;
}

/** Loads data into the store of its kind. */
function setData(parsed: ParsedFile) {
  if (parsed.kind === 'demand') useDemandStore.getState().setScenario(parsed.data);
  else if (parsed.kind === 'supply') useSupplyStore.getState().setScenario(parsed.data);
  else useProjectsStore.getState().setData(parsed.data);
}

/** Restores the active data of a kind to its sample values. */
function resetKind(kind: ScenarioKind) {
  if (kind === 'demand') useDemandStore.getState().reset();
  else if (kind === 'supply') useSupplyStore.getState().reset();
  else useProjectsStore.getState().reset();
}

const loadedMessage: Record<ScenarioKind, string> = {
  demand: he.files.loadedDemand,
  supply: he.files.loadedSupply,
  projects: he.files.loadedProjects,
};

/** The .xlsx file type, for the open picker and the file input. */
/** Whether a dropped or picked file is a spreadsheet (a demand workbook) rather than a scenario JSON file. */
const isWorkbook = (file: File) => /\.xlsx$/i.test(file.name) || file.type === XLSX_MIME;

/** Sub-sectors per sector in the catalogue, and the baseline labels (for sub-sectors an older scenario lacks). */
const catalogSubKeys = Object.fromEntries(
  catalog.sectors.filter((s) => s.subSectors).map((s) => [s.key, s.subSectors!.map((x) => x.key)]),
);
const subLabels = Object.fromEntries(baselineDemand.sectors.flatMap((s) => (s.subSectors ?? []).map((x) => [x.key, x.label])));

/** A red error notification (a failed server call gets a Hebrew sentence, see `describeError`). */
const fail = (title: string, e: unknown) => notifyError(e, { title, autoClose: 8000 });

/**
 * The file actions of the actions window (⚙) and of dragging a file into the window: save, open, compare, duplicate and reset.
 * Inside an iframe, save shows the JSON for copying.
 */
export function useScenarioActions() {
  /** Loads a parsed file; first asks when it would replace edits that no file has (see `wouldReplaceEdits`). */
  const apply = useCallback(async (parsed: ParsedFile) => {
    if (wouldReplaceEdits(parsed)) {
      const slot = targetSlot(parsed);
      const name = (slot.current as { name?: string }).name ?? '';
      if (!(await askReplace(he.files.replaceMessage(he.server.kinds[parsed.kind]!, name)))) return;
    }
    setData(parsed);
    markActiveSaved(parsed.kind);
    notifications.show({ color: 'teal', message: loadedMessage[parsed.kind] });
  }, []);

  const save = useCallback(async (kind: ScenarioKind, saveAs: boolean) => {
    const data = getData(kind);
    if (isEmbedded) {
      useExportDialog.getState().showText(safeFileName(data.name, kind), serialize(kind, data));
      return;
    }
    try {
      await saveScenario(kind, data, saveAs);
      markActiveSaved(kind);
      notifications.show({ color: 'teal', message: he.files.saved });
    } catch (e) {
      if (!isAbort(e)) fail(he.files.saveError, e);
    }
  }, []);

  const open = useCallback(async () => {
    try {
      await apply(await openScenario());
    } catch (e) {
      if (!isAbort(e)) fail(he.files.error, e);
    }
  }, [apply]);

  /**
   * Reads a demand workbook (picked, or the given file) into the active demand scenario: the sectors it covers get its
   * yearly data, the others are kept.
   */
  const importDemandWorkbook = useCallback(async (given?: File) => {
    const t = he.workbook;
    try {
      const file =
        given ??
        (isEmbedded
          ? await pickFileWithInput(`.xlsx,${XLSX_MIME}`)
          : await fileOpen({ extensions: ['.xlsx'], mimeTypes: [XLSX_MIME], description: t.description }));
      const { readDemandWorkbook, NoDemandSheetError } = await import('./demandWorkbookFile');
      assertFileSize(file.size);
      let parsed;
      try {
        parsed = await readDemandWorkbook(await file.arrayBuffer());
      } catch (e) {
        // "No sheet" is about the file's content; anything else (a corrupt file) keeps its own reason.
        if (e instanceof NoDemandSheetError) throw new ScenarioFileError(t.noSheet);
        throw new ScenarioFileError(t.unreadable(e instanceof Error ? e.message : String(e)));
      }
      const { rows, skipped } = parsed;
      const store = useDemandStore.getState();
      const { scenario, report } = applyDemandRows(store.scenario, rows, subLabels, catalogSubKeys);
      if (!report.matched.length) throw new ScenarioFileError(t.nothing);
      let imported;
      try {
        imported = finishImport(scenario, file.name);
      } catch (e) {
        throw new ScenarioFileError(t.invalid(e instanceof Error ? e.message : String(e)));
      }
      const name = imported.name;
      clearHandle('demand');
      store.setScenario(imported);
      const labelOf = new Map(scenario.sectors.map((s) => [s.key, s.label]));
      notifications.show({
        color: 'teal',
        title: t.loaded(name),
        message: t.report(
          report.matched.length,
          report.years ? `${report.years[0]}–${report.years[1]}` : '',
          report.missing.map((k) => labelOf.get(k) ?? k).join(', '),
          report.unmatched.length + report.badUnits.length,
          skipped,
        ),
        autoClose: 10000,
      });
    } catch (e) {
      if (!isAbort(e)) fail(t.error, e);
    }
  }, []);

  /** Writes the active demand scenario as a demand workbook (gross yearly demand in TOE). Embedded: as CSV text. */
  const exportDemandWorkbook = useCallback(async () => {
    const scenario = useDemandStore.getState().scenario;
    const rows = demandRows(scenario);
    const stem = `${safeFileStem(scenario.name, 'demand')}.demand`;
    try {
      if (isEmbedded) {
        useExportDialog.getState().showText(`${stem}.csv`, toCsv([[...DEMAND_COLUMNS], ...rows]).replace(/^\uFEFF/, ''));
        return;
      }
      const { writeDemandWorkbook } = await import('./demandWorkbookFile');
      await downloadBlob(await writeDemandWorkbook(rows), `${stem}.xlsx`);
    } catch (e) {
      if (!isAbort(e)) fail(he.workbook.exportError, e);
    }
  }, []);

  const openFile = useCallback(
    async (file: File) => {
      if (isWorkbook(file)) return importDemandWorkbook(file);
      try {
        await apply(await readScenarioFile(file));
      } catch (e) {
        fail(he.files.error, e);
      }
    },
    [apply, importDemandWorkbook],
  );

  const loadCompare = useCallback(async () => {
    try {
      const parsed = await openScenario(false);
      if (parsed.kind === 'projects') throw new ScenarioFileError(he.compare.notProjects);
      const c = useCompareStore.getState();
      if (parsed.kind === 'demand') c.setDemand(parsed.data);
      else c.setSupply(parsed.data);
      notifications.show({
        color: 'blue',
        message:
          parsed.kind === 'demand'
            ? he.compare.loadedDemand(parsed.data.name)
            : he.compare.loadedSupply(parsed.data.name),
      });
    } catch (e) {
      if (!isAbort(e)) fail(he.files.error, e);
    }
  }, []);

  const duplicate = useCallback((kind: ScenarioKind) => {
    const d = structuredClone(getData(kind));
    const copy = { ...d, id: crypto.randomUUID(), name: d.name + he.topBar.copySuffix };
    clearHandle(kind);
    setData({ kind, data: copy } as ParsedFile);
  }, []);

  /** The confirmation is done in an in-page window (TopBar), because confirm() does not work inside an iframe. */
  const reset = useCallback((kind: ScenarioKind) => {
    clearHandle(kind);
    forgetActive(kind);
    resetKind(kind);
  }, []);

  /** Saving to the server (when it is available): the same envelope as a file. */
  const saveToServer = useCallback(async (kind: ScenarioKind) => {
    try {
      const meta = await api.saveScenario(JSON.parse(serialize(kind, getData(kind))));
      notifications.show({ color: 'teal', message: he.server.saved(meta.name) });
    } catch (e) {
      fail(he.server.error, e);
    }
  }, []);

  /** Opening a scenario saved on the server: checked like an opened file. */
  const openFromServer = useCallback(
    async (id: string) => {
      try {
        await apply(parseScenarioText(JSON.stringify(await api.getScenario(id))));
      } catch (e) {
        fail(he.server.error, e);
      }
    },
    [apply],
  );

  return {
    save,
    open,
    openFile,
    loadCompare,
    duplicate,
    reset,
    saveToServer,
    openFromServer,
    importDemandWorkbook,
    exportDemandWorkbook,
  };
}
