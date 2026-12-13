// Rows of the entry list (US-04). The list is windowed: only rows near the view are in the DOM.
import { swipe, longPress } from '../gestures.ts';
import { allByTestId, byTestId } from '../selectors.ts';

export const entryList = {
  rows: () => allByTestId('entry-row'),
  swipeStrip: () => byTestId('swipe-action'),

  /** Titles of the rows in the DOM, top to bottom. */
  async titles(): Promise<string[]> {
    const rows = await this.rows();
    const out: string[] = [];
    for (const row of rows) out.push(await row.$('[data-testid="entry-title"]').getText());
    return out;
  },

  /** The row with this exact title (it must be in the DOM). */
  async row(title: string): Promise<WebdriverIO.Element> {
    for (const row of await this.rows()) {
      if ((await row.$('[data-testid="entry-title"]').getText()) === title) return row;
    }
    throw new Error(`No row titled "${title}" in the list`);
  },

  async open(title: string): Promise<void> {
    await (await this.row(title)).click();
    await byTestId('entry-detail').waitForDisplayed();
  },

  /** Swipe left: delete with Undo (US-16 AC 5). */
  async swipeToDelete(title: string): Promise<void> {
    await swipe(await this.row(title), 'left');
  },

  /** Swipe right: copy the password (US-16 AC 6). */
  async swipeToCopy(title: string): Promise<void> {
    await swipe(await this.row(title), 'right');
  },

  /** Long-press: the row's menu as a bottom sheet (US-16 AC 7). */
  async openMenu(title: string): Promise<void> {
    await longPress(await this.row(title));
    await byTestId('context-menu').waitForDisplayed();
  },
};
