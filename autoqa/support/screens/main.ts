// The open vault in the phone layout (US-16): app bar, list, bottom bar, + button.
import { allByTestId, byTestId } from '../selectors.ts';

export const main = {
  root: () => byTestId('screen-main'),
  title: () => byTestId('list-title'),
  count: () => byTestId('list-count'),
  lock: () => byTestId('appbar-lock'),
  more: () => byTestId('appbar-more'),
  /** "Save a copy…" in the ⋮ menu (US-16 AC 12). */
  saveCopy: () => byTestId('menu-save-copy'),
  back: () => byTestId('appbar-back'),
  fab: () => byTestId('fab-new-entry'),
  search: () => byTestId('search-input'),
  searchClear: () => byTestId('search-clear'),
  /** "No entries match '<query>'" */
  searchEmpty: () => byTestId('search-empty'),
  list: () => byTestId('entry-list'),
  empty: () => byTestId('list-empty'),
  emptyAddEntry: () => byTestId('list-add-entry'),
  navAll: () => byTestId('nav-all'),
  navFavorites: () => byTestId('nav-favorites'),
  navGroups: () => byTestId('nav-groups'),
  storedHereBanner: () => byTestId('stored-here-banner'),
  storedHereDismiss: () => byTestId('stored-here-dismiss'),
  storedHereSaveCopy: () => byTestId('stored-here-save-copy'),
  saveBanner: () => byTestId('save-banner'),
  menu: () => byTestId('context-menu'),

  /** The number shown in the app bar for the current view. */
  async countValue(): Promise<number> {
    return Number((await this.count().getText()).match(/\d+/)?.[0] ?? NaN);
  },

  /** Opens a group from the Groups tab and waits for its list. */
  async openGroup(name: string): Promise<void> {
    await this.navGroups().click();
    await byTestId('groups-screen').waitForDisplayed();
    for (const group of await allByTestId('sidebar-group')) {
      if ((await group.$('.name').getText()) === name) {
        await group.click();
        await expect(this.title()).toHaveText(name);
        return;
      }
    }
    throw new Error(`No group named "${name}"`);
  },

  /** Lock from the app bar and wait for the unlock screen. */
  async lockVault(): Promise<void> {
    await this.lock().click();
    await byTestId('screen-unlock').waitForDisplayed();
  },
};
