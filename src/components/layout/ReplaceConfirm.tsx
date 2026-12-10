import { Modal } from '@mantine/core';
import { he } from '../../i18n/he';
import { useReplaceConfirm } from '../../io/replaceConfirm';
import { ConfirmBody } from './ConfirmBody';

/** The modal behind `askReplace`: opening a file over edited data asks first (mounted once, in the app shell). */
export function ReplaceConfirm() {
  const pending = useReplaceConfirm((s) => s.pending);
  const answer = useReplaceConfirm((s) => s.answer);
  const t = he.files;
  return (
    <Modal opened={pending !== null} onClose={() => answer(false)} title={t.replaceTitle} size="sm">
      <ConfirmBody
        message={pending?.message ?? ''}
        confirmLabel={t.replaceConfirm}
        cancelLabel={he.topBar.cancel}
        onCancel={() => answer(false)}
        onConfirm={() => answer(true)}
      />
    </Modal>
  );
}
