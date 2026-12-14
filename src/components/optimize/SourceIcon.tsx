import type { ReactNode } from 'react';

/** The H₂ label shared by the hydrogen glyphs (a text node, so it follows the icon's colour). */
const H2 = ({ x = 12, y = 16 }: { x?: number; y?: number }) => (
  <text x={x} y={y} fontSize="9" fontWeight="700" fill="currentColor" stroke="none" textAnchor="middle">
    H₂
  </text>
);

const FLAME = 'M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.2 2-4.2.3 1.5 1 2.2 1.8 2.7C10.5 8 11 5.5 12 3z';
const DROP = 'M12 3c3 4 6 7 6 10a6 6 0 0 1-12 0c0-3 3-6 6-10z';
const PANEL = (
  <>
    <path d="M4 8h16l2 8H2z" />
    <path d="M9.3 8l-.6 8M14.7 8l.6 8M3 12h18" />
  </>
);

/** One line glyph per supply source key (24×24 grid, stroke only), in the style of `layout/icons.tsx`. */
const GLYPHS: Record<string, ReactNode> = {
  gas: <path d={FLAME} />,
  lng: (
    <>
      <path d="M3 16h18l-2.5 4h-13z" />
      <circle cx="8.5" cy="11" r="3.2" />
      <circle cx="15.5" cy="11" r="3.2" />
    </>
  ),
  gasCcs: (
    <>
      <g transform="translate(3 -1) scale(.75)">
        <path d={FLAME} />
      </g>
      <rect x="3" y="17" width="18" height="4" rx="1.5" />
      <path d="M12 14v1.5" />
    </>
  ),
  coal: <path d="M3 19l3.5-6 4 1.5L14 8l3.5 5.5L21 19zM10.5 14.5L9 19M14 8l.5 11" />,
  solar: (
    <>
      {PANEL}
      <path d="M12 16v4M8 20h8" />
    </>
  ),
  solarRooftop: (
    <>
      <path d="M3 12l9-8 9 8M5 11v9h14v-9" />
      <path d="M9 13h6l.7 3H8.3z" />
    </>
  ),
  // Agro-PV: a tilted panel raised high on two posts, with crop sprouts growing on the ground beneath it
  solarAgro: (
    <>
      <path d="M3.5 10.5l3-6h14l-3 6zM5 7.5h14M13.5 4.5l-1.5 6" />
      <path d="M6.5 10.5V21M17.5 10.5V21M3 21h18" />
      <path d="M10 21v-3.5M10 17.5l-1.7-1.6M10 17.5l1.7-1.6M14 21v-3.5M14 17.5l-1.7-1.6M14 17.5l1.7-1.6" />
    </>
  ),
  csp: (
    <>
      <circle cx="12" cy="8" r="2.5" />
      <path d="M12 10.5V18M12 1.5v2M6 4l1.2 1.2M18 4l-1.2 1.2M4 8h1.8M18.2 8H20M5 21l3.5-3M19 21l-3.5-3M9.5 21h5" />
    </>
  ),
  wind: (
    <>
      <circle cx="12" cy="11" r="1.2" />
      <path d="M12 9.8V3M12 11l6.5 4M12 11l-6.5 4M12 12.2V21M9 21h6" />
    </>
  ),
  geothermal: (
    <>
      {/* deep geothermal: the Earth cut open (a quarter out of the circle) with a heat dome and steam, and a power bolt below */}
      <path d="M12 2a10 10 0 1 0 10 10H12z" />
      <path d="M12 8.5a3.5 3.5 0 0 1 3.5 3.5" />
      <path d="M15 7.8c-.9-1 .9-1.5 0-3.1M17.6 7.8c-.9-1 .9-1.5 0-3.1M20.2 7.8c-.9-1 .9-1.5 0-3.1" />
      <path d="M10 13.7L6.6 17.3h3L7.5 19.6" />
    </>
  ),
  storage: (
    <>
      <rect x="3" y="8" width="16" height="9" rx="2" />
      <path d="M21 11v3M11 9.5l-2 3h3l-1 3" />
    </>
  ),
  pumpedHydro: (
    <>
      <path d="M4 5q2-2 4 0t4 0t4 0t4 0M4 19q2-2 4 0t4 0t4 0t4 0" />
      <path d="M9 8v6m-2-2l2 2 2-2M15 14V8m-2 2l2-2 2 2" />
    </>
  ),
  nuclear: (
    <>
      <circle cx="12" cy="12" r="1.5" />
      <ellipse cx="12" cy="12" rx="9" ry="3.6" />
      <ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(60 12 12)" />
      <ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(120 12 12)" />
    </>
  ),
  fusion: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M3 12h3M18 12h3M12 3v3M12 18v3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
    </>
  ),
  importElectricity: <path d="M12 3v2M12 5l-4 16M12 5l4 16M6 8h12M8.5 14h7M7 21h10" />,
  importFossil: <path d={DROP} />,
  importClean: (
    <>
      <path d={DROP} />
      <path d="M12 18v-6M12 15c-2 0-3-1.2-3-3 2 0 3 1 3 3zM12 13.5c2 0 3-1.2 3-3-2 0-3 1-3 3z" />
    </>
  ),
  hydrogenImport: (
    <>
      <rect x="3" y="7" width="18" height="11" rx="5.5" />
      <H2 y={15} />
    </>
  ),
  hydrogenPower: (
    <>
      <path d="M3 21V11l5 3v-3l5 3V5h5v16zM3 21h18" />
      <path d="M15.5 9.5v-0.01M15.5 13v-0.01M15.5 16.5v-0.01" />
    </>
  ),
  hydrogenGreen: (
    <>
      <circle cx="10.5" cy="13.5" r="8" />
      <H2 x={10.5} y={16.5} />
      <path d="M16 6c3.5 0 5 1.5 5 4.5-3.5 0-5-1.5-5-4.5z" />
    </>
  ),
  hydrogenBlue: (
    <>
      <circle cx="10.5" cy="13.5" r="8" />
      <H2 x={10.5} y={16.5} />
      <path d="M18.5 3c1.5 1.8 2.5 3 2.5 4.3a2.5 2.5 0 0 1-5 0c0-1.3 1-2.5 2.5-4.3z" />
    </>
  ),
  wte: <path d="M4 8h16M6 8l1 12h10l1-12M10 8V5h4v3M10 11.5v6M14 11.5v6" />,
  other: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12h.01M12 12h.01M16 12h.01" strokeWidth={2.6} />
    </>
  ),
};

/** Whether a supply source key has its own glyph (the others get the generic one). */
export const hasSourceIcon = (sourceKey: string): boolean => sourceKey in GLYPHS;

/** The icon of a supply source: a line glyph in the current text colour; an unknown key gets the generic "other" glyph. */
export function SourceIcon({ sourceKey, size = 20 }: { sourceKey: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ flex: 'none' }}
    >
      {GLYPHS[sourceKey] ?? GLYPHS.other}
    </svg>
  );
}
