import { fileSave } from 'browser-fs-access';
import { useExportDialog } from './exportDialog';
import { isAbort, isEmbedded } from './scenarioFiles';

/** Downloads text as a file. Inside an iframe it shows it for copying. Returns false if the user cancelled. */
export async function downloadText(fileName: string, text: string, mimeType: string): Promise<boolean> {
  if (isEmbedded) {
    useExportDialog.getState().showText(fileName, text.replace(/^\uFEFF/, ''));
    return true;
  }
  return save(new Blob([text], { type: mimeType }), fileName);
}

/** Downloads an image (data URL) as a file. Inside an iframe it shows it for manual saving. */
export async function downloadImage(fileName: string, dataUrl: string): Promise<boolean> {
  if (isEmbedded) {
    useExportDialog.getState().showImage(fileName, dataUrl);
    return true;
  }
  return save(await (await fetch(dataUrl)).blob(), fileName);
}

/** Saves a blob through the file picker (or a plain download). Returns false when the user cancelled. */
export const downloadBlob = (blob: Blob, fileName: string): Promise<boolean> => save(blob, fileName);

/** Saves a blob through the file picker (or a plain download). Returns false if the user cancelled. */
async function save(blob: Blob, fileName: string): Promise<boolean> {
  const dot = fileName.lastIndexOf('.');
  try {
    await fileSave(blob, { fileName, extensions: dot > 0 ? [fileName.slice(dot)] : [] });
    return true;
  } catch (e) {
    if (isAbort(e)) return false;
    throw e;
  }
}
