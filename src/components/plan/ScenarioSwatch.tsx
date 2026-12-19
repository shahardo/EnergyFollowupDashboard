/**
 * The scenario "LED": a recessed coloured rectangle (24×12, in clearly different hues per scenario) with a glint, like an LED on a physical button.
 * Appears in the scenario selector and at the left of each row in its list.
 */
export function ScenarioSwatch({ color }: { color: string }) {
  return (
    <span
      aria-hidden
      style={{
        display: 'inline-block',
        width: 24,
        height: 12,
        borderRadius: 3,
        flexShrink: 0,
        border: '1px solid rgba(0,0,0,0.35)',
        // A glint on the top half, over the LED colour
        background: `linear-gradient(180deg, rgba(255,255,255,0.6) 0%, rgba(255,255,255,0.12) 45%, rgba(0,0,0,0.12) 100%), ${color}`,
        // Recessed: an inner shadow at the top, a light line under the recess, and a soft halo in the LED colour
        boxShadow: `inset 0 1px 2px rgba(0,0,0,0.45), 0 1px 0 rgba(255,255,255,0.75), 0 0 4px ${color}66`,
      }}
    />
  );
}
