import { notifications } from '@mantine/notifications';
import { describeError } from '../api/errorText';

/** What `notifyError` shows besides the error's own text. */
interface NotifyOptions {
  /** A bold title line. */
  title?: string;
  /** A sentence before the error's text, which then goes in parentheses ("the server failed (timeout)"). */
  prefix?: string;
  /** How long it stays (ms). */
  autoClose?: number;
}

/** A red notification for a failed action: the error's Hebrew text (`describeError`), with an optional title or prefix. */
export function notifyError(e: unknown, { title, prefix, autoClose }: NotifyOptions = {}): void {
  const text = describeError(e);
  notifications.show({ color: 'red', title, message: prefix ? `${prefix} (${text})` : text, autoClose });
}
