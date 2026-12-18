import { Button, Code, Group, Text } from '@mantine/core';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api, isAbortError, LOG_CHUNK_NEARLY_FULL_CHARS, type RunStatus } from '../../api/client';
import { describeError } from '../../api/errorText';
import { he } from '../../i18n/he';
import { isActiveStatus } from '../../pages/optimize/runText';
import { retryDelay, shouldGiveUp } from '../../pages/optimize/backoff';
import { appendLog, logText } from '../../pages/optimize/logLines';
import { PANEL_COLLAPSE_MS } from '../controls/busy';
import { Disclosure } from '../controls/Disclosure';

/** How often the output of an active run is read (ms). */
const LOG_POLL_MS = 1000;
/** Distance from the bottom (px) within which the output stays "stuck" to the end and follows new lines. */
const STICK_PX = 24;

/**
 * The solver output of a run, live: while the run is active only what was added (offset) is read every second, and after it ended it is read once
 * to the end. Collapses with a triangle handle; opening and closing are up to the page (opens when a run starts, closes when it ends successfully).
 * Scrolls to the end as long as the user has not scrolled up.
 */
export function RunLog({
  runId,
  status,
  opened,
  onToggle,
}: {
  runId: string;
  status: RunStatus;
  opened: boolean;
  onToggle: () => void;
}) {
  const active = isActiveStatus(status);
  const [log, setLog] = useState<{ id: string; lines: string[] }>({ id: runId, lines: [] });
  /** Why reading stopped (after repeated failures), or null; `attempt` restarts the reading (the reconnect button). */
  const [stalled, setStalled] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const offset = useRef(0);
  const box = useRef<HTMLPreElement>(null);
  const stick = useRef(true);

  // A different run: start from the beginning
  useEffect(() => {
    offset.current = 0;
    stick.current = true;
    setLog({ id: runId, lines: [] });
    setStalled(null);
  }, [runId]);

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    const read = async () => {
      try {
        // Read until there is nothing more (a long log comes in several chunks).
        for (;;) {
          const r = await api.getLog(runId, offset.current);
          if (!live) return;
          if (r.text) setLog((prev) => (prev.id === runId ? { id: runId, lines: appendLog(prev.lines, r.text) } : prev));
          const more = r.offset > offset.current && r.text.length > 0;
          offset.current = r.offset;
          if (!more || r.text.length < LOG_CHUNK_NEARLY_FULL_CHARS) break;
        }
        failures = 0;
        setStalled(null);
      } catch (e) {
        if (!live || isAbortError(e)) return;
        failures += 1;
        if (shouldGiveUp(failures)) {
          setStalled(describeError(e));
          return; // the reconnect button starts it again
        }
      }
      if (live && (active || failures > 0)) timer = setTimeout(read, retryDelay(failures, LOG_POLL_MS));
    };
    read();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [runId, active, attempt]);

  const text = useMemo(() => (log.id === runId ? logText(log.lines) : ''), [log, runId]);

  useLayoutEffect(() => {
    const el = box.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [text, opened]);

  return (
    <Disclosure label={he.optimize.log} opened={opened} onToggle={onToggle} durationMs={PANEL_COLLAPSE_MS}>
      {stalled !== null && (
        <Group gap="xs" mt={4}>
          <Text size="xs" c="red">
            {he.optimize.logStalled(stalled)}
          </Text>
          <Button size="compact-xs" variant="light" onClick={() => setAttempt((n) => n + 1)}>
            {he.optimize.reconnect}
          </Button>
        </Group>
      )}
      {text ? (
        <Code
          block
          ref={box}
          fz="xs"
          mt={4}
          style={{ direction: 'ltr', maxHeight: 300, overflow: 'auto', whiteSpace: 'pre' }}
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
          }}
        >
          {text}
        </Code>
      ) : (
        <Text size="xs" c="dimmed" mt={4}>
          {he.optimize.logEmpty}
        </Text>
      )}
    </Disclosure>
  );
}
