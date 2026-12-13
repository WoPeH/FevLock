// Unlock the remembered vault (US-02).
import { byTestId } from '../selectors.ts';

export const unlock = {
  root: () => byTestId('screen-unlock'),
  vaultName: () => byTestId('unlock-vault-name'),
  password: () => byTestId('unlock-password'),
  submit: () => byTestId('unlock-submit'),
  progress: () => byTestId('unlock-progress'),
  error: () => byTestId('unlock-error'),
  notice: () => byTestId('unlock-notice'),
  openOther: () => byTestId('unlock-open-other'),
  createNew: () => byTestId('unlock-create-new'),

  /** Types the password and presses Unlock, without waiting for the result. */
  async submitPassword(password: string): Promise<void> {
    await this.password().setValue(password);
    await this.submit().click();
  },

  /** Unlocks and waits for the entry list. */
  async unlockWith(password: string): Promise<void> {
    await this.submitPassword(password);
    await byTestId('screen-main').waitForDisplayed({ timeout: 30_000 });
  },
};
