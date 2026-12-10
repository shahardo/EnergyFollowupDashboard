import { he } from '../i18n/he';

/** The largest file the app reads (25 MB): a scenario or a workbook is a few hundred KB, so more is a mistake. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

/** Thrown for a file that cannot be loaded; `message` is Hebrew and fit to show. */
export class FileTooLargeError extends Error {}

/** Throws `FileTooLargeError` when `size` (bytes) is over the limit: called before the file is read into memory. */
export function assertFileSize(size: number, limit = MAX_FILE_BYTES): void {
  if (size > limit) throw new FileTooLargeError(he.files.tooLarge(Math.round(limit / (1024 * 1024))));
}
