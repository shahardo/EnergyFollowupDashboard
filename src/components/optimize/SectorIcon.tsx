import type { ReactNode } from 'react';

const DROP = 'M12 3c3 4 6 7 6 10a6 6 0 0 1-12 0c0-3 3-6 6-10z';
const FLAME = 'M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.2 2-4.2.3 1.5 1 2.2 1.8 2.7C10.5 8 11 5.5 12 3z';
const WHEELS = (
  <>
    <circle cx="7.5" cy="17" r="1.7" />
    <circle cx="16.5" cy="17" r="1.7" />
  </>
);

/** One line glyph per demand sector / sub-sector key (24×24 grid, stroke only), in the style of `SourceIcon.tsx`. */
const GLYPHS: Record<string, ReactNode> = {
  residential: <path d="M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6" />,
  commercial: <path d="M5 21V4h9v17M14 9h5v12M3 21h18M8 8h2M8 12h2M8 16h2M17 13v.01M17 17v.01" />,
  industry: <path d="M3 21V10l6 4v-4l6 4V9M15 9V3h4v18M3 21h18" />,
  heatCoolResidential: (
    <>
      <path d="M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0zM12 9v7" />
      <path d="M18 6h3M18 10h3" />
    </>
  ),
  heatCoolCommercial: (
    <>
      <path d="M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0zM12 9v7" />
      <path d="M17 5l3 3M20 5l-3 3M18.5 4v5" />
    </>
  ),
  industrialHeat: (
    <>
      <path d={FLAME} />
      <path d="M5 21h14" />
    </>
  ),
  transport: (
    <>
      <path d="M3 16V8h14v8M17 11h3l1.5 3v2H17M3 16h18" />
      {WHEELS}
    </>
  ),
  transportPrivate: (
    <>
      <path d="M3 16v-4l2.2-5h13.6L21 12v4zM3 12h18" />
      {WHEELS}
    </>
  ),
  transportPublic: (
    <>
      <rect x="4" y="4" width="16" height="13" rx="2" />
      <path d="M4 11h16M8 17v3M16 17v3M8 14h.01M16 14h.01" />
    </>
  ),
  transportFreight: (
    <>
      <path d="M2 6h12v11H2zM14 10h4l3 3v4h-7" />
      <circle cx="6.5" cy="18" r="1.8" />
      <circle cx="17.5" cy="18" r="1.8" />
    </>
  ),
  transportAgri: (
    <>
      <circle cx="7" cy="16" r="3.5" />
      <circle cx="18" cy="17.5" r="2" />
      <path d="M4 12.5V7h5l2 5.5M10.5 16H16M13 12.5V8h3l1.5 4.5" />
    </>
  ),
  transportHeavy: (
    <>
      <rect x="3" y="17" width="12" height="3.5" rx="1.75" />
      <path d="M5 17v-4h7v4M12 13l5-9 3 2.5-1 4M17 4l-1 9" />
    </>
  ),
  transportAviation: <path d="M2 15l8-4V5a2 2 0 0 1 4 0v6l8 4v2l-8-2v4l2 1.5V22l-4-1-4 1v-1.5L10 19v-4l-8 2z" />,
  transportShipping: <path d="M3 17l2 3.5h14l2-3.5zM6 17v-6h12v6M9 11V7h6v4M12 3v4" />,
  ai: (
    <>
      <rect x="7" y="7" width="10" height="10" rx="1.5" />
      <path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4M10.5 10.5h3v3h-3z" />
    </>
  ),
  water: <path d={DROP} />,
  agri: <path d="M12 21v-9M12 12c-4 0-6-2-6-6 4 0 6 2 6 6zM12 15c4 0 6-2 6-6-4 0-6 2-6 6zM8 21h8" />,
  pa: <path d="M5 21V4M5 4h13l-3 4 3 4H5" />,
  /** The total row. */
  _total: <path d="M18 5H7l6 7-6 7h11" />,
  _other: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12h.01M12 12h.01M16 12h.01" strokeWidth={2.6} />
    </>
  ),
};

/** Whether a sector or sub-sector key has its own glyph (the others get the generic one). */
export const hasSectorIcon = (sectorKey: string): boolean => sectorKey in GLYPHS && !sectorKey.startsWith('_');

/** The icon of a demand sector or sub-sector: a line glyph in the current text colour; an unknown key gets a generic one. */
export function SectorIcon({ sectorKey, size = 20 }: { sectorKey: string | null; size?: number }) {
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
      {(sectorKey && GLYPHS[sectorKey]) || GLYPHS._other}
    </svg>
  );
}
