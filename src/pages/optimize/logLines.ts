/** The most lines of a run's solver output kept on screen (older lines are dropped as new ones arrive). */
export const MAX_LOG_LINES = 5000;

/** A line as shown: only what follows its last `\r` (a progress bar the solver rewrites in place). */
export function collapseLine(line: string): string {
  const parts = line.split('\r').filter((p) => p !== '');
  return parts.length ? parts[parts.length - 1]! : '';
}

/** The whole output as shown (`\r`-rewritten lines at their last state). */
export function displayLog(raw: string): string {
  return raw.split('\n').map(collapseLine).join('\n');
}

/**
 * Adds a chunk of output to the kept lines: only the new chunk is split, the last line may still be growing (it is
 * kept raw until its `\n` arrives), and at most `max` lines are kept. Returns a new array.
 */
export function appendLog(lines: readonly string[], chunk: string, max = MAX_LOG_LINES): string[] {
  if (!chunk) return lines.slice();
  const parts = chunk.split('\n');
  const out = lines.slice();
  let last = (out.pop() ?? '') + parts[0]!;
  for (let i = 1; i < parts.length; i++) {
    out.push(collapseLine(last));
    last = parts[i]!;
  }
  out.push(last);
  return out.length > max ? out.slice(out.length - max) : out;
}

/** The kept lines as the text to show. */
export function logText(lines: readonly string[]): string {
  if (!lines.length) return '';
  return [...lines.slice(0, -1), collapseLine(lines[lines.length - 1]!)].join('\n');
}
