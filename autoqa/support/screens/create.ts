// Create a new vault (US-01). On Android there is no location step (US-16 AC 10).
import { byTestId } from '../selectors.ts';

export const create = {
  root: () => byTestId('screen-create'),
  name: () => byTestId('create-name'),
  password: () => byTestId('create-password'),
  confirm: () => byTestId('create-confirm'),
  strength: () => byTestId('create-strength'),
  lengthHint: () => byTestId('create-length-hint'),
  weakWarning: () => byTestId('create-weak-warning'),
  mismatch: () => byTestId('create-mismatch'),
  error: () => byTestId('create-error'),
  progress: () => byTestId('create-progress'),
  submit: () => byTestId('create-submit'),
  cancel: () => byTestId('create-cancel'),

  async fill(name: string, password: string, confirm = password): Promise<void> {
    await this.name().setValue(name);
    await this.password().setValue(password);
    await this.confirm().setValue(confirm);
  },

  /** Fills the form, presses Create and waits for the vault to open. New vaults use the
   *  production Argon2 settings, so this takes seconds on an emulator. */
  async createVault(name: string, password: string): Promise<void> {
    await this.fill(name, password);
    await this.submit().click();
    await byTestId('screen-main').waitForDisplayed({ timeout: 60_000 });
  },
};
