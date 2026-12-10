import { create } from 'zustand';

/**
 * The state of the window that shows content for manual saving, when a file cannot be downloaded (inside an iframe, for example the Artifact).
 * Text (JSON, CSV) is shown for copying; an image (PNG) is shown for saving with a right click.
 */
interface ExportDialogState {
  open: boolean;
  fileName: string;
  text: string | null;
  imageUrl: string | null;
  showText: (fileName: string, text: string) => void;
  showImage: (fileName: string, imageUrl: string) => void;
  close: () => void;
}

/** The manual export window's store (not persisted). */
export const useExportDialog = create<ExportDialogState>()((set) => ({
  open: false,
  fileName: '',
  text: null,
  imageUrl: null,
  showText: (fileName, text) => set({ open: true, fileName, text, imageUrl: null }),
  showImage: (fileName, imageUrl) => set({ open: true, fileName, text: null, imageUrl }),
  close: () => set({ open: false }),
}));
