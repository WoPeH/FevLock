// The recovery question right after an unlock (US-02 AC 11, TD-02 "Recovery copies").
import { byTestId } from '../selectors.ts';

export const recoveryDialog = {
  root: () => byTestId('recovery-dialog'),
  title: () => $('[data-testid="recovery-dialog"] h2'),
  message: () => $('#recovery-dialog-message'),
  /** **Restore**, or **Restore anyway** when the vault changed since. */
  restore: () => byTestId('recovery-restore'),
  discard: () => byTestId('recovery-discard'),
  /** **Save as a copy**: only when the vault changed since. */
  saveCopy: () => byTestId('recovery-save-copy'),
  error: () => byTestId('recovery-dialog-error'),
};
