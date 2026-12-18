import { Collapse, UnstyledButton } from '@mantine/core';
import { useId, type ReactNode } from 'react';
import { COLLAPSE_MS, withBusyCursor } from './busy';
import classes from './Disclosure.module.css';

/** Runs a toggle under the wait cursor, held through the Collapse animation. */
const busy = (fn: () => void, ms: number) => () => withBusyCursor(fn, ms);

interface Props {
  label: ReactNode;
  opened: boolean;
  onToggle: () => void;
  /** Extra content in the handle row (for example a counter), after the title. */
  extra?: ReactNode;
  /** The animation's length (ms; default `COLLAPSE_MS`); the wait cursor is held that long. */
  durationMs?: number;
  children: ReactNode;
}

/** The rotating triangle (points to the end of the line when closed, down when open). */
function Triangle() {
  return (
    <svg className={classes.triangle} width="10" height="10" viewBox="0 0 10 10" aria-hidden>
      <path d="M2 1 L9 5 L2 9 Z" fill="currentColor" />
    </svg>
  );
}

/**
 * A bare triangle handle that expands / collapses something (e.g. a group row in a parameter panel). When
 * `expandable` is false it keeps its width but shows nothing, so rows stay aligned.
 */
export function DisclosureHandle({
  opened,
  onToggle,
  label,
  expandable = true,
}: {
  opened: boolean;
  onToggle: () => void;
  label: string;
  expandable?: boolean;
}) {
  if (!expandable) return <span className={classes.spacer} aria-hidden />;
  return (
    <UnstyledButton
      className={`${classes.handle} ${classes.bare}`}
      onClick={busy(onToggle, COLLAPSE_MS)}
      aria-expanded={opened}
      aria-label={label}
      title={label}
    >
      <Triangle />
    </UnstyledButton>
  );
}

/** A handle with a triangle and a label that toggles something elsewhere (e.g. a group in a chart). */
export function DisclosureToggle({
  label,
  opened,
  onToggle,
  durationMs = COLLAPSE_MS,
}: {
  label: ReactNode;
  opened: boolean;
  onToggle: () => void;
  durationMs?: number;
}) {
  return (
    <UnstyledButton className={classes.handle} onClick={busy(onToggle, durationMs)} aria-expanded={opened}>
      <Triangle />
      {label}
    </UnstyledButton>
  );
}

/** A collapsible section: a handle with a rotating triangle and a title, and the content in a Collapse. */
export function Disclosure({ label, opened, onToggle, extra, durationMs = COLLAPSE_MS, children }: Props) {
  const id = useId();
  return (
    <div>
      <UnstyledButton className={classes.handle} onClick={busy(onToggle, durationMs)} aria-expanded={opened} aria-controls={id}>
        <Triangle />
        <span>{label}</span>
        {extra}
      </UnstyledButton>
      <Collapse expanded={opened} id={id} transitionDuration={durationMs}>
        {children}
      </Collapse>
    </div>
  );
}
