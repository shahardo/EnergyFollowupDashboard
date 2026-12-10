import { ActionIcon, Button, Checkbox, Divider, Group, Modal, ScrollArea, Stack, Text, TextInput, Tooltip } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, RUN_NAME_MAX, type Run } from '../../api/client';
import { describeError } from '../../api/errorText';
import { he } from '../../i18n/he';
import { parseCsv, toCsv } from '../../io/csvExport';
import { downloadBlob, downloadText } from '../../io/download';
import { assertFileSize, FileTooLargeError } from '../../io/fileLimits';
import { useExportDialog } from '../../io/exportDialog';
import { runsTable, parseRunNames } from '../../io/runsTable';
import { isAbort, isEmbedded, pickFileWithInput } from '../../io/scenarioFiles';
import { readSheets, writeSheet, XLSX_MIME } from '../../io/xlsx';
import { ConfirmBody } from '../layout/ConfirmBody';
import {
  CloseIcon,
  CsvExportIcon,
  CsvImportIcon,
  ExcelExportIcon,
  ExcelImportIcon,
  SaveIcon,
  TrashIcon,
} from '../layout/icons';

/** How many runs the manager lists (the server's maximum). */
const LIST_LIMIT = 500;

const isActive = (r: Run) => r.status === 'queued' || r.status === 'running';

interface Props {
  opened: boolean;
  onClose: () => void;
  /** A run's description without its name: date · mode · status. */
  describe: (r: Run) => string;
  /** Called after runs were deleted or renamed, so the page refreshes its list (and the run on display). */
  onChanged: (deleted: string[]) => void;
}

/**
 * The saved-runs manager (the "ניהול הרצות" modal): rename runs (the names are staged and written to the server by
 * "שמירה"; "ביטול" discards them), tick rows and delete them with the trash can under the checkboxes. Deleted rows are only hidden until "שמירה" (which asks first, in the same modal:
 * no window.confirm in an iframe); "ביטול" restores them. The list can be exported as CSV or Excel, and names can be loaded back from either
 * (matched by run id, staged like typed names).
 */
export function RunsManager({ opened, onClose, describe, onChanged }: Props) {
  const t = he.optimize;
  const [runs, setRuns] = useState<Run[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  /** Runs marked for deletion: hidden from the list, deleted on the server only by "שמירה"; "ביטול" brings them back. */
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const committing = useRef(false);

  const fail = (e: unknown) =>
    notifications.show({ color: 'red', message: `${he.server.error} (${describeError(e)})` });

  const load = useCallback(async () => {
    try {
      const list = await api.listRuns(LIST_LIMIT);
      setRuns(list);
      setNames(Object.fromEntries(list.map((r) => [r.id, r.name ?? ''])));
      setSelected((prev) => new Set([...prev].filter((id) => list.some((r) => r.id === id && !isActive(r)))));
    } catch (e) {
      fail(e);
    }
  }, []);

  useEffect(() => {
    if (opened) {
      setConfirming(false);
      setRemoved(new Set());
      setSelected(new Set());
      load();
    }
  }, [opened, load]);

  const shown = runs.filter((r) => !removed.has(r.id));
  /** The shown runs whose staged name differs from the saved one. */
  const renamed = shown.filter((r) => (names[r.id] ?? '').trim() !== (r.name ?? ''));
  const dirty = renamed.length > 0 || removed.size > 0;

  /** Writes the staged changes to the server (deletions, then names), then closes. */
  const commit = async () => {
    if (committing.current) return; // a second click or key press while the first write is still going
    committing.current = true;
    setConfirming(false);
    setBusy(true);
    const deleted: string[] = [];
    let renamedCount = 0;
    let failed = false;
    try {
      for (const id of removed) {
        await api.deleteRun(id);
        deleted.push(id);
      }
      for (const r of renamed) {
        await api.renameRun(r.id, (names[r.id] ?? '').trim());
        renamedCount++;
      }
      if (deleted.length) notifications.show({ color: 'teal', message: t.deleted(deleted.length) });
      if (renamedCount) notifications.show({ color: 'teal', message: t.files.saved(renamedCount) });
    } catch (e) {
      failed = true;
      fail(e);
    } finally {
      committing.current = false;
      setBusy(false);
      // Whatever was written is no longer staged; a failure keeps the rest for another try
      setRuns((list) => list.filter((r) => !deleted.includes(r.id)));
      setRemoved((prev) => new Set([...prev].filter((id) => !deleted.includes(id))));
      if (deleted.length || renamedCount) onChanged(deleted);
    }
    if (!failed) onClose();
  };

  /** Moves the ticked runs to the removed set (still restorable by "ביטול"). */
  const removeSelected = () => {
    setRemoved((prev) => new Set([...prev, ...selected]));
    setSelected(new Set());
  };

  const table = () =>
    runsTable(
      runs,
      names,
      (id) => t.modes[runs.find((r) => r.id === id)?.runMode ?? 'free']?.label ?? '',
      (id) => t.statusWord[runs.find((r) => r.id === id)?.status ?? 'done'] ?? '',
    );

  const exportCsv = () =>
    downloadText('osemosys-runs.csv', toCsv(table()), 'text/csv;charset=utf-8').catch(fail);

  const exportExcel = async () => {
    try {
      // The sandboxed Artifact can't download: it shows the CSV text, like the demand export
      if (isEmbedded) useExportDialog.getState().showText('osemosys-runs.csv', toCsv(table()).replace(/^\uFEFF/, ''));
      else await downloadBlob(await writeSheet(t.files.sheet, table()), 'osemosys-runs.xlsx');
    } catch (e) {
      fail(e);
    }
  };

  /** Stages the names of a loaded table for the runs it names (by id). */
  const stage = (loaded: Map<string, string> | null) => {
    if (!loaded) {
      notifications.show({ color: 'red', message: t.files.noColumns });
      return;
    }
    const known = new Set(runs.map((r) => r.id));
    const matched = [...loaded].filter(([id]) => known.has(id));
    setNames((n) => ({ ...n, ...Object.fromEntries(matched.map(([id, name]) => [id, name.slice(0, RUN_NAME_MAX)])) }));
    notifications.show({ color: 'teal', message: t.files.loaded(matched.length, loaded.size - matched.length) });
  };

  const loadFile = async (kind: 'csv' | 'xlsx') => {
    try {
      const file = await pickFileWithInput(kind === 'csv' ? '.csv,text/csv' : `.xlsx,${XLSX_MIME}`);
      assertFileSize(file.size);
      if (kind === 'csv') return stage(parseRunNames(parseCsv(await file.text())));
      const sheets = await readSheets(await file.arrayBuffer());
      stage(sheets.map(parseRunNames).find((m) => m !== null) ?? null);
    } catch (e) {
      if (!isAbort(e)) {
        notifications.show({ color: 'red', message: e instanceof FileTooLargeError ? e.message : t.files.error });
      }
    }
  };

  const deletable = shown.filter((r) => !isActive(r));
  const allSelected = deletable.length > 0 && deletable.every((r) => selected.has(r.id));
  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <Modal opened={opened} onClose={onClose} title={t.manageTitle} size="lg">
      {confirming ? (
        <ConfirmBody
          message={t.confirmDelete(removed.size)}
          confirmLabel={t.confirm}
          cancelLabel={t.back}
          onConfirm={commit}
          onCancel={() => setConfirming(false)}
        />
      ) : runs.length === 0 ? (
        <Text size="sm" c="dimmed">
          {t.noRuns}
        </Text>
      ) : (
        <Stack gap="xs">
          {/* Left-aligned (the end side in RTL): "ייצוא" + CSV / Excel icons, then "ייבוא" + CSV / Excel icons */}
          <Group gap="xs" justify="flex-end" wrap="wrap">
            <Text size="xs" fw={600}>
              {t.files.exportLabel}
            </Text>
            <Tooltip label={t.files.exportCsv}>
              <ActionIcon size="lg" variant="light" color="blue" aria-label={t.files.exportCsv} onClick={exportCsv}>
                <CsvExportIcon size={22} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t.files.exportExcel}>
              <ActionIcon size="lg" variant="light" color="green" aria-label={t.files.exportExcel} onClick={exportExcel}>
                <ExcelExportIcon size={22} />
              </ActionIcon>
            </Tooltip>
            <Text size="xs" fw={600} ms="md">
              {t.files.importLabel}
            </Text>
            <Tooltip label={t.files.loadCsv}>
              <ActionIcon size="lg" variant="light" color="blue" aria-label={t.files.loadCsv} onClick={() => loadFile('csv')}>
                <CsvImportIcon size={22} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t.files.importExcel}>
              <ActionIcon size="lg" variant="light" color="green" aria-label={t.files.importExcel} onClick={() => loadFile('xlsx')}>
                <ExcelImportIcon size={22} />
              </ActionIcon>
            </Tooltip>
          </Group>
          <Text size="xs" c="dimmed">
            {t.files.hint}
          </Text>
          <Checkbox
            size="xs"
            label={t.selectAll}
            checked={allSelected}
            indeterminate={!allSelected && selected.size > 0}
            onChange={(e) => setSelected(e.currentTarget.checked ? new Set(deletable.map((r) => r.id)) : new Set())}
          />
          <ScrollArea.Autosize mah="60vh">
            <Stack gap={6}>
              {shown.map((r) => (
                <Group key={r.id} gap="xs" wrap="nowrap" align="center">
                  <Tooltip label={t.activeRun} disabled={!isActive(r)}>
                    <Checkbox
                      size="xs"
                      aria-label={describe(r)}
                      disabled={isActive(r)}
                      checked={selected.has(r.id)}
                      onChange={(e) => toggle(r.id, e.currentTarget.checked)}
                    />
                  </Tooltip>
                  <TextInput
                    size="xs"
                    style={{ flex: '0 1 220px' }}
                    aria-label={t.runName}
                    placeholder={t.noName}
                    maxLength={RUN_NAME_MAX}
                    value={names[r.id] ?? ''}
                    onChange={(e) => {
                      const value = e.currentTarget.value;
                      setNames((n) => ({ ...n, [r.id]: value }));
                    }}
                    onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  />
                  <Text size="xs" c="dimmed" style={{ flex: 1 }} truncate>
                    {describe(r)}
                  </Text>
                </Group>
              ))}
            </Stack>
          </ScrollArea.Autosize>
          <Divider />
          {/* One trash can below the dividing line, at the checkbox side: marks the ticked rows for deletion (applied by "שמירה") */}
          <Group justify="space-between" gap="xs">
            <Tooltip label={t.deleteSelected(selected.size)}>
              <ActionIcon
                variant="light"
                color="red"
                aria-label={t.deleteSelected(selected.size)}
                disabled={selected.size === 0 || busy}
                onClick={removeSelected}
              >
                <TrashIcon />
              </ActionIcon>
            </Tooltip>
            <Group gap="xs">
              <Button variant="default" leftSection={<CloseIcon size={16} />} onClick={onClose} disabled={busy}>
                {t.back}
              </Button>
              <Button
                leftSection={<SaveIcon size={16} />}
                onClick={() => (removed.size > 0 ? setConfirming(true) : commit())}
                disabled={!dirty}
                loading={busy}
              >
                {t.save}
              </Button>
            </Group>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}
