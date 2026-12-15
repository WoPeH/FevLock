// US-17 Handle save problems. Faults are caused from outside the app (support/faults.ts);
// after each, the vault file on disk is checked to be one complete version, and which one (AC 9).
import {
  clearDownloads, downloadsVaults, persistedPermission, pullFromDownloads, readAppConfig, relaunchApp,
  rememberedVaultPath, startWithVault,
} from '../support/app.ts';
import { systemBack } from '../support/contexts.ts';
import { recoveryCopies, vaultFolderFiles, vaultFolderReadOnly } from '../support/faults.ts';
import { cancelPicker, saveToDownloads } from '../support/picker.ts';
import { entryForm, entryList, main, saveProblems, unlock } from '../support/screens/index.ts';
import {
  checkVault, pullAppFile, TEST_PASSWORD, vaultEntries, type VaultEntry, type VaultReport,
} from '../support/vault.ts';

const NEW_TITLE = 'Unsaved Bank';

/** A vault file that opened; anything else fails the test with check_vault's reason. */
function opened(report: VaultReport): Extract<VaultReport, { ok: true }> {
  if (!report.ok) throw new Error(`The vault does not open: ${report.message}`);
  return report;
}

/** Adds an entry through the + button and goes back to the list. */
async function addEntry(title: string): Promise<void> {
  await main.fab().click();
  await entryForm.fill({ title, username: 'saver@example.org', password: 'CANARY-entry-17a1' });
  await entryForm.saveEntry();
  await systemBack();
  await main.list().waitForDisplayed();
}

/** Titles of all rows in the list (the list is windowed: not only those on screen). */
async function listTitles(): Promise<string[]> {
  return (await entryList.allRows()).map((r) => r.title);
}

describe('US-17 Handle save problems @save-problems', () => {
  describe('write errors (app storage, vaults/ folder read-only)', () => {
    /** The seeded vault as check_vault reports it: the version on disk before any change. */
    let before: Extract<VaultReport, { ok: true }>;
    let entries: VaultEntry[];
    /** The vault file in app storage. */
    let vaultPath: string;

    beforeEach(async () => {
      clearDownloads();
      const source = await startWithVault();
      before = opened(checkVault(source));
      entries = vaultEntries(source);
      vaultPath = rememberedVaultPath();
    });
    after(() => clearDownloads());

    /** AC 9: the file in app storage is still the complete version from before the change. */
    const expectOldVersionOnDisk = () => expect(checkVault(pullAppFile(vaultPath))).toEqual(before);

    /** Titles on screen whose entries are not favorites, other than `except`. */
    async function nonFavoritesShown(count: number): Promise<VaultEntry[]> {
      const shown = await entryList.titles();
      const found = entries.filter((e) => !e.favorite && shown.includes(e.title));
      if (found.length < count) throw new Error(`Only ${found.length} non-favorite entries on screen`);
      return found.slice(0, count);
    }

    async function toggleHeart(title: string): Promise<void> {
      await entryList.scrollTo(title);
      const heart = await entryList.heart(title);
      const was = await heart.getAttribute('data-favorite');
      await heart.click();
      await expect(heart).toHaveAttribute('data-favorite', was === 'true' ? 'false' : 'true');
    }

    it('US-17 AC1: a failed save keeps the change in the app and shows the reason with Retry and Save a copy as…', async () => {
      vaultFolderReadOnly(true);

      await addEntry(NEW_TITLE);

      await saveProblems.waitForProblem('io');
      // The reason differs by Android version (SP5); the start is the app's own text.
      await expect(saveProblems.message()).toHaveText(/^The vault could not be saved: \S/);
      await expect(saveProblems.retry()).toBeDisplayed();
      await expect(saveProblems.retry()).toHaveText('Retry');
      await expect(saveProblems.saveCopy()).toBeDisplayed();
      await expect(saveProblems.saveCopy()).toHaveText('Save a copy as…');
      await expect(saveProblems.saveHere()).not.toBeExisting();
      await expect(saveProblems.resolve()).not.toBeExisting();
      // The change stays in the app.
      await expect(main.count()).toHaveText('21');
      expect(await listTitles()).toContain(NEW_TITLE);
      // AC 9: the file is the old version, and the failed save left nothing next to it.
      expectOldVersionOnDisk();
      expect(vaultFolderFiles()).toEqual(['E2E.fevlock']);
    });

    it('US-17 AC1: Retry saves the vault once the cause is gone', async () => {
      vaultFolderReadOnly(true);
      await addEntry(NEW_TITLE);
      await saveProblems.waitForProblem('io');

      vaultFolderReadOnly(false);
      await saveProblems.retry().click();

      await saveProblems.waitForSaved();
      const saved = opened(checkVault(pullAppFile(vaultPath)));
      expect(saved).toMatchObject({ vaultId: before.vaultId, entries: 21 });
      expect(saved.titles).toContain(NEW_TITLE);
    });

    it('US-17 AC2: another change while not saved tries again and saves the whole vault', async () => {
      const [first, second] = await nonFavoritesShown(2);
      vaultFolderReadOnly(true);
      await addEntry(NEW_TITLE);
      await saveProblems.waitForProblem('io');

      // Still failing: the problem stays and the file keeps the old version.
      await toggleHeart(first.title);
      await expect(saveProblems.banner()).toHaveAttribute('data-kind', 'io');
      expectOldVersionOnDisk();

      // Cause gone: the next change saves everything that was not saved, not only itself.
      vaultFolderReadOnly(false);
      await toggleHeart(second.title);

      await saveProblems.waitForSaved();
      const file = pullAppFile(vaultPath);
      const saved = opened(checkVault(file));
      expect(saved).toMatchObject({ vaultId: before.vaultId, entries: 21, favorites: before.favorites + 2 });
      expect(saved.titles).toContain(NEW_TITLE);
      const favorites = vaultEntries(file).filter((e) => e.favorite).map((e) => e.id);
      expect(favorites).toEqual(expect.arrayContaining([first.id, second.id]));
    });

    it('US-17 AC1: Save a copy as… writes the vault to a file picked in the system picker, and FevLock goes on with it', async () => {
      const [later] = await nonFavoritesShown(1);
      vaultFolderReadOnly(true);
      await addEntry(NEW_TITLE);
      await saveProblems.waitForProblem('io');

      // Leaving the picker makes no file, and the problem stays.
      await saveProblems.saveCopy().click();
      await cancelPicker();
      await browser.pause(1000);
      expect(downloadsVaults()).toEqual([]);
      await expect(saveProblems.banner()).toHaveAttribute('data-kind', 'io');

      await saveProblems.saveCopy().click();
      await saveToDownloads('Rescued.fevlock');

      await saveProblems.waitForSaved();
      const copy = opened(checkVault(pullFromDownloads('Rescued.fevlock')));
      expect(copy).toMatchObject({ name: before.name, entries: 21 });
      expect(copy.titles).toContain(NEW_TITLE);
      // A copy is a new vault (TD-02), and it is now the remembered one, with a lasting permission.
      expect(copy.vaultId).not.toBe(before.vaultId);
      const remembered = readAppConfig()?.vault as { path: string; vaultId: string; fileName?: string };
      expect(remembered).toMatchObject({ vaultId: copy.vaultId, fileName: 'Rescued.fevlock' });
      expect(remembered.path).toMatch(/^content:\/\//);
      expect(persistedPermission(remembered.path)).toBe(3);
      expectOldVersionOnDisk();

      // The next change is saved to the copy; the file in app storage stays as it was.
      await toggleHeart(later.title);
      await browser.waitUntil(
        () => vaultEntries(pullFromDownloads('Rescued.fevlock')).find((e) => e.id === later.id)?.favorite === true,
        { timeout: 5000, timeoutMsg: 'The change after Save a copy as… is not in the copy' },
      );
      await expect(saveProblems.banner()).not.toBeExisting();
      expectOldVersionOnDisk();
    });

    it("US-17 AC3: Lock with unsaved changes asks \"Your changes aren't saved\"; Cancel keeps the vault open", async () => {
      vaultFolderReadOnly(true);
      await addEntry(NEW_TITLE);
      await saveProblems.waitForProblem('io');

      await main.lock().click();

      await expect(saveProblems.unsavedDialog()).toBeDisplayed();
      await expect(saveProblems.unsavedTitle()).toHaveText("Your changes aren't saved");
      await expect(saveProblems.unsavedSaveCopy()).toHaveText('Save a copy as…');
      await expect(saveProblems.unsavedAnyway()).toHaveText('Lock anyway');
      await expect(saveProblems.unsavedCancel()).toHaveText('Cancel');

      await saveProblems.unsavedCancel().click();

      await expect(saveProblems.unsavedDialog()).not.toBeExisting();
      await expect(main.root()).toBeDisplayed();
      expect(await listTitles()).toContain(NEW_TITLE);
      await expect(saveProblems.banner()).toHaveAttribute('data-kind', 'io');
      expectOldVersionOnDisk();
    });

    it('US-17 AC3: Lock anyway locks, and the changes that could not be saved are gone', async () => {
      vaultFolderReadOnly(true);
      await addEntry(NEW_TITLE);
      await saveProblems.waitForProblem('io');
      await main.lock().click();

      await saveProblems.unsavedAnyway().click();

      await expect(unlock.root()).toBeDisplayed();
      // A lock the user chose writes no recovery copy (only auto-lock does, AC 4).
      expect(recoveryCopies()).toEqual([]);
      vaultFolderReadOnly(false);
      await unlock.unlockWith(TEST_PASSWORD);
      await expect(main.count()).toHaveText('20');
      expect(await listTitles()).not.toContain(NEW_TITLE);
      await expect($('[data-testid="recovery-dialog"]')).not.toBeExisting();
      expectOldVersionOnDisk();
    });

    it('US-17 AC3: Save a copy as… in the question saves the changes to a picked file, then locks', async () => {
      vaultFolderReadOnly(true);
      await addEntry(NEW_TITLE);
      await saveProblems.waitForProblem('io');
      await main.lock().click();

      // Leaving the picker keeps the question.
      await saveProblems.unsavedSaveCopy().click();
      await cancelPicker();
      await expect(saveProblems.unsavedDialog()).toBeDisplayed();
      await expect(main.root()).toBeDisplayed();
      expect(downloadsVaults()).toEqual([]);

      await saveProblems.unsavedSaveCopy().click();
      await saveToDownloads('Before lock.fevlock');

      await expect(unlock.root()).toBeDisplayed();
      const copy = opened(checkVault(pullFromDownloads('Before lock.fevlock')));
      expect(copy).toMatchObject({ name: before.name, entries: 21 });
      expect(copy.titles).toContain(NEW_TITLE);
      expect(copy.vaultId).not.toBe(before.vaultId);
      // The copy is the vault FevLock now remembers, also after the app restarts (D-07):
      // unlocking it shows the change.
      expect(readAppConfig()?.vault).toMatchObject({ vaultId: copy.vaultId, fileName: 'Before lock.fevlock' });
      expectOldVersionOnDisk();
      await relaunchApp();
      await expect(unlock.vaultName()).toHaveText(before.name);
      await unlock.unlockWith(TEST_PASSWORD);
      await expect(main.count()).toHaveText('21');
      expect(await listTitles()).toContain(NEW_TITLE);
    });
  });
});
