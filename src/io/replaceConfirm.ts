import { create } from 'zustand';

/** The open "replace your edits?" question, if any: its text and how to answer. */
interface ReplaceConfirmState {
  pending: { message: string; resolve: (ok: boolean) => void } | null;
  /** Answers the open question (the modal's buttons). */
  answer: (ok: boolean) => void;
}

export const useReplaceConfirm = create<ReplaceConfirmState>((set, get) => ({
  pending: null,
  answer: (ok) => {
    get().pending?.resolve(ok);
    set({ pending: null });
  },
}));

/**
 * Asks the user (in the page's modal, not `confirm()`, which a sandboxed iframe blocks) whether to replace their
 * edits; resolves true on "yes", false on "no". A question asked while another is open answers the old one "no".
 */
export function askReplace(message: string): Promise<boolean> {
  return new Promise((resolve) => {
    useReplaceConfirm.getState().pending?.resolve(false);
    useReplaceConfirm.setState({ pending: { message, resolve } });
  });
}
