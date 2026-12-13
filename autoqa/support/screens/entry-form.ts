// The add / edit form (US-05, US-07); a full-screen sheet on the phone.
import { byTestId } from '../selectors.ts';

export type EntryFields = { title?: string; username?: string; password?: string; url?: string; notes?: string };

export const entryForm = {
  root: () => byTestId('entry-form'),
  title: () => byTestId('form-title'),
  username: () => byTestId('form-username'),
  password: () => byTestId('form-password'),
  /** "Unchanged" under the password while the edit form still keeps the stored one. */
  passwordHint: () => byTestId('form-password-hint'),
  passwordToggle: () => byTestId('form-password-toggle'),
  url: () => byTestId('form-url'),
  notes: () => byTestId('form-notes'),
  group: () => byTestId('form-group'),
  generate: () => byTestId('form-generate'),
  save: () => byTestId('form-save'),
  cancel: () => byTestId('form-cancel'),
  error: () => byTestId('form-error'),
  discardDialog: () => byTestId('form-discard-dialog'),
  discardConfirm: () => byTestId('form-discard-confirm'),
  keepEditing: () => byTestId('form-discard-cancel'),

  async fill(fields: EntryFields): Promise<void> {
    for (const [key, value] of Object.entries(fields) as [keyof EntryFields, string | undefined][]) {
      if (value !== undefined) await this[key]().setValue(value);
    }
  },

  /** The name of the group chosen in the Group field. */
  async groupName(): Promise<string> {
    return browser.execute((select: HTMLSelectElement) => select.selectedOptions[0]?.textContent ?? '',
      (await this.group()) as unknown as HTMLSelectElement);
  },

  /** Presses Save and waits for the form to close. */
  async saveEntry(): Promise<void> {
    await this.save().click();
    await this.root().waitForDisplayed({ reverse: true, timeout: 15_000 });
  },
};
