// "Vault file not found": the remembered vault file is gone (US-02 AC 4).
import { byTestId } from '../selectors.ts';

export const vaultMissing = {
  root: () => byTestId('screen-vault-missing'),
  title: () => $('[data-testid="screen-vault-missing"] h1'),
  /** The path, or a picker file's name. */
  path: () => byTestId('missing-path'),
  openOther: () => byTestId('missing-open-other'),
  createNew: () => byTestId('missing-create-new'),
  /** Only when a recovery copy of the vault exists. */
  saveRecovery: () => byTestId('missing-save-recovery'),
  error: () => byTestId('missing-error'),
};
