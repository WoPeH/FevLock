// The Groups tab on the phone (US-12): the group list, + New group and the inline name field.
import { inNative } from '../contexts.ts';
import { longPress } from '../gestures.ts';
import { allByTestId, byTestId } from '../selectors.ts';
import { main } from './main.ts';

/** A group row as the screen shows it. */
export type ShownGroup = { name: string; count: number; isDefault: boolean };

export const groups = {
  root: () => byTestId('groups-screen'),
  rows: () => allByTestId('sidebar-group'),
  newGroup: () => byTestId('sidebar-new-group'),
  nameInput: () => byTestId('group-name-input'),
  nameError: () => byTestId('group-name-error'),
  deleteDialog: () => byTestId('delete-group-dialog'),
  deleteTitle: () => byTestId('delete-group-dialog').$('h2'),
  deleteMessage: () => byTestId('delete-group-dialog').$('p'),
  deleteConfirm: () => byTestId('delete-group-confirm'),
  deleteCancel: () => byTestId('delete-group-cancel'),

  /** Opens the Groups tab. */
  async open(): Promise<void> {
    await main.navGroups().click();
    await this.root().waitForDisplayed();
  },

  /** The rows top to bottom, read in one go. */
  async shown(): Promise<ShownGroup[]> {
    return browser.execute(() => [...document.querySelectorAll<HTMLElement>('[data-testid="sidebar-group"]')].map((row) => ({
      name: row.querySelector('.name')?.textContent ?? '',
      count: Number(row.querySelector('.count')?.textContent),
      isDefault: row.dataset.default === 'true',
    })));
  },

  /** The row of the group with this exact name. */
  async row(name: string): Promise<WebdriverIO.Element> {
    for (const row of await this.rows()) {
      if ((await row.$('.name').getText()) === name) return row;
    }
    throw new Error(`No group named "${name}"`);
  },

  /** Long-press: the group's menu as a bottom sheet (AC 4). */
  async openMenu(name: string): Promise<void> {
    await longPress(await this.row(name));
    await byTestId('context-menu').waitForDisplayed();
  },

  /** Types a name into the open name field and presses the keyboard's Enter key. The field
   *  opens empty or with the old name selected, so typing replaces it, as for a user.
   *  (`setValue` would clear it first, and WebDriver's clear moves focus out of the field,
   *  which saves or closes it.) */
  async enterName(name: string): Promise<void> {
    await this.nameInput().addValue(name);
    await expect(this.nameInput()).toHaveValue(name, { trim: false });
    // KEYCODE_ENTER through Android's input, as the soft keyboard's Enter key sends it.
    await inNative(() => driver.pressKeyCode(66));
  },
};
