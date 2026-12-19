import { VisuallyHidden } from '@mantine/core';

/**
 * A dot for the detail selector: dot size = amount of detail. The name is accessible and also shows on hover.
 * The dot of the current state (`active`) is green with a soft glow, so the selection reads at a glance.
 */
export function DetailDot({ size, text, active }: { size: number; text: string; active?: boolean }) {
  return (
    <span
      title={text}
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 18, width: 18 }}
    >
      <span
        aria-hidden
        style={{
          width: size,
          height: size,
          borderRadius: '50%',
          background: active ? 'var(--mint)' : 'currentColor',
          boxShadow: active ? '0 0 0 3px color-mix(in srgb, var(--mint) 28%, transparent)' : undefined,
        }}
      />
      <VisuallyHidden>{text}</VisuallyHidden>
    </span>
  );
}
