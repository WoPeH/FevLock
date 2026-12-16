// Save problems (US-17): the banner above the list, the conflict dialog, the outside-change
// banner and "Your changes aren't saved".
import { byTestId } from '../selectors.ts';

export type SaveProblemKind = 'io' | 'missing' | 'conflict';

export const saveProblems = {
  banner: () => byTestId('save-banner'),
  message: () => byTestId('save-banner-message'),
  retry: () => byTestId('save-banner-retry'),
  saveHere: () => byTestId('save-banner-save-here'),
  /** **Save it again…**: a picker file FevLock can no longer write (Android 10 and later, US-18). */
  saveAgain: () => byTestId('save-banner-save-again'),
  resolve: () => byTestId('save-banner-resolve'),
  saveCopy: () => byTestId('save-banner-save-copy'),
  error: () => byTestId('save-banner-error'),

  conflictDialog: () => byTestId('conflict-dialog'),
  conflictTitle: () => $('[data-testid="conflict-dialog"] h2'),
  conflictOverwrite: () => byTestId('conflict-overwrite'),
  conflictSaveCopy: () => byTestId('conflict-save-copy'),
  conflictCancel: () => byTestId('conflict-cancel'),

  externalBanner: () => byTestId('external-change-banner'),
  externalReload: () => byTestId('external-change-reload'),
  externalDismiss: () => byTestId('external-change-dismiss'),

  unsavedDialog: () => byTestId('unsaved-dialog'),
  unsavedTitle: () => $('[data-testid="unsaved-dialog"] h2'),
  unsavedSaveCopy: () => byTestId('unsaved-save-copy'),
  unsavedAnyway: () => byTestId('unsaved-anyway'),
  unsavedCancel: () => byTestId('unsaved-cancel'),

  /** Waits for the banner with this kind of problem (`data-kind`). */
  async waitForProblem(kind: SaveProblemKind): Promise<void> {
    await this.banner().waitForDisplayed({ timeoutMsg: `No save banner (expected "${kind}")` });
    await browser.waitUntil(async () => (await this.banner().getAttribute('data-kind')) === kind, {
      timeout: 5000,
      timeoutMsg: `The save banner is not "${kind}"`,
    });
  },

  /** Waits until no save problem is shown: the vault was saved. */
  async waitForSaved(): Promise<void> {
    await this.banner().waitForDisplayed({ reverse: true, timeoutMsg: 'The save banner is still shown' });
  },
};
