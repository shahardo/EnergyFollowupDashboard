import type { ReactNode } from 'react';

/** אייקונים קטנים בקו (SVG בתוך הקוד, בלי ספריית אייקונים). */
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

/** שמירה (דיסקט). */
export const SaveIcon = () => (
  <Icon>
    <path d="M6 4h10l4 4v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2" />
    <circle cx="12" cy="14" r="2" />
    <path d="M14 4v4H8V4" />
  </Icon>
);

/** שרת (שני מדפים). */
export const ServerIcon = () => (
  <Icon>
    <rect x="4" y="4" width="16" height="7" rx="1.5" />
    <rect x="4" y="13" width="16" height="7" rx="1.5" />
    <path d="M8 7.5h.01M8 16.5h.01" />
  </Icon>
);

/** פתיחה (תיקייה). */
export const FolderIcon = () => (
  <Icon>
    <path d="M5 19l2.757-7.351A1 1 0 0 1 8.693 11H21a1 1 0 0 1 .986 1.164l-.996 5.211A2 2 0 0 1 19.026 19H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h4l3 3h7a2 2 0 0 1 2 2v2" />
  </Icon>
);

/** השוואה (קו רציף וקו מקווקו). */
export const CompareIcon = () => (
  <Icon>
    <path d="M3 18l6-6 4 4 8-8" />
    <path d="M3 12l6-3 4 2 8-4" strokeDasharray="2 3" />
  </Icon>
);

/** שכפול (שני דפים). */
export const CopyIcon = () => (
  <Icon>
    <rect x="8" y="8" width="12" height="12" rx="2" />
    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  </Icon>
);

/** איפוס (חצים מסתובבים). */
export const ResetIcon = () => (
  <Icon>
    <path d="M20 11A8.1 8.1 0 0 0 4.5 9M4 5v4h4" />
    <path d="M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4" />
  </Icon>
);

/** "נגן": משולש מלא שפונה שמאלה (קדימה בעברית). */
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
