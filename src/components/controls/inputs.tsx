/** Small helpers for controls. */

/** The value of a Mantine NumberInput (a number, or a string when the field is empty or mid-typing); fallback when there is no number. */
export const numOr = (v: string | number, fallback: number) => (typeof v === 'number' ? v : fallback);

/** A small colour square next to the name of a sector or source, like a legend symbol. */
export function ColorSquare({ color }: { color: string }) {
  return <span aria-hidden style={{ width: 10, height: 10, borderRadius: 2, background: color, flexShrink: 0 }} />;
}
