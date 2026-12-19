/** The two looks of the app (`uiStore.look`): flat ("Paper & Ink", the default) and violet ("Soft Violet"). See `tokens.css`. */
export const LOOKS = ['flat', 'violet'] as const;
export type Look = (typeof LOOKS)[number];

/** Puts the look on `<html>` (`data-look`), where the token and CSS-module rules read it. */
export function applyLook(look: Look) {
  document.documentElement.dataset.look = look;
}

/** The look on `<html>` (flat when none is set), for the chart code that draws outside CSS. */
export function activeLook(): Look {
  return typeof document !== 'undefined' && document.documentElement.dataset.look === 'violet' ? 'violet' : 'flat';
}
