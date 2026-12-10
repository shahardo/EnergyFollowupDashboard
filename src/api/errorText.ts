import { he } from '../i18n/he';
import { ApiError } from './client';

/**
 * The text a user should see for a failed call: a Hebrew sentence for the kinds of failure that have no useful
 * server text (a timeout, a proxy's HTML error page, an overload), else the server's own message. Any other error
 * (a file error, a bug) keeps its own message.
 */
export function describeError(e: unknown): string {
  if (!(e instanceof ApiError)) return e instanceof Error ? e.message : String(e);
  const t = he.server.errors;
  if (e.status === 0) return e.message === 'timeout' ? t.timeout : t.unreachable;
  if (e.status === 401 || e.status === 403) return he.server.tokenNeeded;
  if (e.status === 413) return t.tooLarge;
  if (e.status === 429) return t.busy;
  if (e.status === 502 && e.message.startsWith('unexpected response')) return t.badAnswer;
  if (e.status >= 500) return t.serverDown(e.status);
  return e.message;
}
