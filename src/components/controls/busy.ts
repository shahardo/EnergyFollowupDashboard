import { flushSync } from 'react-dom';
import classes from './busy.module.css';

let active = 0;

/** Duration of the Collapse animations (ms): the wait cursor is held that long when a collapsible opens or closes. */
export const COLLAPSE_MS = 250;

/** Counts the busy tasks in flight and keeps the wait-cursor class on `<body>` while there is at least one. */
function setBusy(on: boolean) {
  active = Math.max(0, active + (on ? 1 : -1));
  document.body.classList.toggle(classes.busy, active > 0);
}

/**
 * Shows the wait cursor around a change whose render is slow (switching a scenario, opening a details panel).
 * The cursor goes on first and one frame is left for the browser to paint it; then `fn` runs with its re-render
 * forced synchronously (`flushSync`, so it is done when the cursor goes off, whether it is a store or a React state
 * update). With `minMs` the cursor stays on until that long after the call (for an animation that runs after the render,
 * e.g. a Collapse closing). Use for user actions only.
 */
export function withBusyCursor(fn: () => void, minMs = 0) {
  const start = performance.now();
  setBusy(true);
  requestAnimationFrame(() =>
    setTimeout(() => {
      try {
        flushSync(fn);
      } finally {
        const left = minMs - (performance.now() - start);
        if (left > 0) setTimeout(() => setBusy(false), left);
        else setBusy(false);
      }
    }, 0),
  );
}

/** Turns the wait cursor on until the returned cleanup runs (for a React transition, see TopBar). */
export function holdBusyCursor() {
  setBusy(true);
  return () => setBusy(false);
}
