// The open vault in the phone layout (US-16): app bar, list, bottom bar, + button.
import { byTestId } from '../selectors.ts';

export const main = {
  root: () => byTestId('screen-main'),
  title: () => byTestId('list-title'),
  count: () => byTestId('list-count'),
  lock: () => byTestId('appbar-lock'),
  more: () => byTestId('appbar-more'),
  back: () => byTestId('appbar-back'),
  fab: () => byTestId('fab-new-entry'),
  search: () => byTestId('search-input'),
  searchClear: () => byTestId('search-clear'),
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

  /** Lock from the app bar and wait for the unlock screen. */
  async lockVault(): Promise<void> {
    await this.lock().click();
    await byTestId('screen-unlock').waitForDisplayed();
  },
};
