/** The two looks of the app (`uiStore.look`): violet ("Soft Violet", the default) and flat ("Paper & Ink"). See `tokens.css`. */
export const LOOKS = ['violet', 'flat'] as const;
export type Look = (typeof LOOKS)[number];

/** The look a new visitor gets. */
export const DEFAULT_LOOK: Look = 'violet';

/** Puts the look on `<html>` (`data-look`), where the token and CSS-module rules read it. */
export function applyLook(look: Look) {
  document.documentElement.dataset.look = look;
}

/** The look on `<html>` (the default when none is set), for the chart code that draws outside CSS. */
export function activeLook(): Look {
  const set = typeof document !== 'undefined' ? document.documentElement.dataset.look : undefined;
  return set === 'flat' || set === 'violet' ? set : DEFAULT_LOOK;
}
