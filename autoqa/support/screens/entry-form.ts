// The add / edit form (US-05, US-07); a full-screen sheet on the phone.
import { closeKeyboard, inNative } from '../contexts.ts';
import { tapAt, tapPoint, type ScreenPoint } from '../gestures.ts';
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

  /** Picks a group as a finger does (US-12 AC 8): taps the Group field, then the name in the
   *  list Android shows for it (a native dialog, not part of the page). */
  async chooseGroup(name: string): Promise<void> {
    // The keyboard opens with the form; while it closes the page moves, so the field is
    // measured until it stays put.
    await closeKeyboard();
    const field = await this.group();
    await field.scrollIntoView({ block: 'center' });
    let point: ScreenPoint = await tapPoint(field);
    for (let i = 0; i < 10; i++) {
      await browser.pause(200);
      const next = await tapPoint(field);
      if (next.x === point.x && next.y === point.y) break;
      point = next;
    }
    await tapAt(point);
    await inNative(async () => {
      const option = await $(`//android.widget.CheckedTextView[@text="${name}"]`);
      await option.waitForDisplayed({ timeoutMsg: `"${name}" is not in the Group list` });
      await option.click();
      await option.waitForDisplayed({ reverse: true, timeoutMsg: 'The Group list stayed open' });
    });
    await browser.waitUntil(async () => (await this.groupName()) === name, { timeoutMsg: `The Group field does not show "${name}"` });
  },

  /** Presses Save and waits for the form to close. */
  async saveEntry(): Promise<void> {
    await this.save().click();
    await this.root().waitForDisplayed({ reverse: true, timeout: 15_000 });
  },
};
