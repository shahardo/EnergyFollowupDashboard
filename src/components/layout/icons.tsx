import type { ReactNode } from 'react';

/** Small line icons (SVG in the code, with no icon library). */
function Icon({ children, size = 18 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  );
}

/** Save (a floppy disk). */
export const SaveIcon = ({ size }: { size?: number } = {}) => (
  <Icon size={size}>
    <path d="M6 4h10l4 4v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2" />
    <circle cx="12" cy="14" r="2" />
    <path d="M14 4v4H8V4" />
  </Icon>
);

/** Server (two shelves). */
export const ServerIcon = () => (
  <Icon>
    <rect x="4" y="4" width="16" height="7" rx="1.5" />
    <rect x="4" y="13" width="16" height="7" rx="1.5" />
    <path d="M8 7.5h.01M8 16.5h.01" />
  </Icon>
);

/** Open (a folder). */
export const FolderIcon = () => (
  <Icon>
    <path d="M5 19l2.757-7.351A1 1 0 0 1 8.693 11H21a1 1 0 0 1 .986 1.164l-.996 5.211A2 2 0 0 1 19.026 19H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h4l3 3h7a2 2 0 0 1 2 2v2" />
  </Icon>
);

/** Compare (a solid line and a dashed line). */
export const CompareIcon = () => (
  <Icon>
    <path d="M3 18l6-6 4 4 8-8" />
    <path d="M3 12l6-3 4 2 8-4" strokeDasharray="2 3" />
  </Icon>
);

/** Duplicate (two pages). */
export const CopyIcon = () => (
  <Icon>
    <rect x="8" y="8" width="12" height="12" rx="2" />
    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  </Icon>
);

/** Reset (rotating arrows). */
export const ResetIcon = () => (
  <Icon>
    <path d="M20 11A8.1 8.1 0 0 0 4.5 9M4 5v4h4" />
    <path d="M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4" />
  </Icon>
);

/** "Play": a filled triangle pointing left (forward in Hebrew). */
export const PlayIcon = () => (
  <svg width={14} height={14} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M19 4.5v15a1 1 0 0 1-1.53.85l-12-7.5a1 1 0 0 1 0-1.7l12-7.5A1 1 0 0 1 19 4.5z" />
  </svg>
);

/** Delete (a bin). */
export const TrashIcon = () => (
  <Icon size={16}>
    <path d="M4 7h16M10 11v6M14 11v6" />
    <path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
  </Icon>
);

/** A spreadsheet (a grid): the demand workbook. */
export const TableIcon = () => (
  <Icon>
    <rect x="4" y="4" width="16" height="16" rx="2" />
    <path d="M4 10h16M4 15h16M10 4v16" />
  </Icon>
);

/** A file page with a content glyph (`rows`) in its upper left and an arrow badge at its lower right. */
function FileArrow({ rows, down, size }: { rows: ReactNode; down: boolean; size: number }) {
  return (
    <Icon size={size}>
      <path d="M4 3h8l4 4v5M4 3v15h7" />
      <path d="M12 3v4h4" />
      {rows}
      <path d={down ? 'M18 14v8M15 19l3 3 3-3' : 'M18 22v-8M15 17l3-3 3 3'} />
    </Icon>
  );
}

const CSV_ROWS = <path d="M7 10h6M7 13h4M7 16h2" />;

/**
 * The Excel look: a worksheet grid behind a filled tile with a white X (as in the Excel logo), and an arrow badge below
 * the sheet (down = export, up = import).
 */
function ExcelArrow({ down, size }: { down: boolean; size: number }) {
  return (
    <Icon size={size}>
      <rect x="8" y="2" width="13.5" height="13" rx="1.5" strokeWidth={1.5} />
      <path d="M8 6.5h13.5M8 10.5h13.5M14.7 2v13" strokeWidth={1.2} />
      <rect x="2" y="6" width="10.5" height="11" rx="1.5" fill="currentColor" strokeWidth={1} />
      <path d="M4.8 9.2l4.9 4.6M9.7 9.2l-4.9 4.6" stroke="#fff" strokeWidth={1.9} />
      <path d={down ? 'M18 17.5v5.5M15.5 20.5l2.5 2.5 2.5-2.5' : 'M18 23v-5.5M15.5 20l2.5-2.5 2.5 2.5'} />
    </Icon>
  );
}

/** Export to CSV: a text file with a download arrow. */
export const CsvExportIcon = ({ size = 16 }: { size?: number }) => <FileArrow rows={CSV_ROWS} down size={size} />;
/** Load from CSV: a text file with an upload arrow. */
export const CsvImportIcon = ({ size = 16 }: { size?: number }) => <FileArrow rows={CSV_ROWS} down={false} size={size} />;
/** Export to Excel: a sheet with a download arrow. */
export const ExcelExportIcon = ({ size = 16 }: { size?: number }) => <ExcelArrow down size={size} />;
/** Import from Excel: a sheet with an upload arrow. */
export const ExcelImportIcon = ({ size = 16 }: { size?: number }) => <ExcelArrow down={false} size={size} />;

/** Cancel (a cross). */
export const CloseIcon = ({ size }: { size?: number } = {}) => (
  <Icon size={size}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Icon>
);
