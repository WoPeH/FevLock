// US-17 Handle save problems. Faults are caused from outside the app (support/faults.ts);
// after each, the vault file on disk is checked to be one complete version, and which one (AC 9).
import { adb } from '../support/adb.ts';
import {
  BACKGROUND_LOCK_MS, clearDownloads, DOWNLOADS, downloadsVaults, pauseUntil, persistedPermission, pressHome,
  pullFromDownloads, readAppConfig, relaunchApp, rememberedVaultPath, returnToApp, startWithPickedVault, startWithVault,
} from '../support/app.ts';
import { systemBack } from '../support/contexts.ts';
import {
  recoveryCopies, recoveryCopyOf, removeFromDownloads, rewriteInDownloads, vaultFolderFiles, vaultFolderReadOnly,
} from '../support/faults.ts';
import { cancelPicker, saveToDownloads } from '../support/picker.ts';
import { entryForm, entryList, main, recoveryDialog, saveProblems, unlock } from '../support/screens/index.ts';
import {
  checkVault, deviceSha256, pullAppFile, sha256File, TEST_PASSWORD, testVault, vaultEntries, type VaultEntry,
  type VaultReport,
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

/** `count` entries shown on screen that are not favorites. */
async function nonFavoritesShown(entries: VaultEntry[], count: number): Promise<VaultEntry[]> {
  const shown = await entryList.titles();
  const found = entries.filter((e) => !e.favorite && shown.includes(e.title));
  if (found.length < count) throw new Error(`Only ${found.length} non-favorite entries on screen`);
  return found.slice(0, count);
}

/** Taps the row's heart (a change that is saved at once, US-13) and waits for it to turn. */
async function toggleHeart(title: string): Promise<void> {
  await entryList.scrollTo(title);
  const heart = await entryList.heart(title);
  const was = await heart.getAttribute('data-favorite');
  await heart.click();
  await expect(heart).toHaveAttribute('data-favorite', was === 'true' ? 'false' : 'true');
}

/** The ids of the favorites in a vault file. */
const favoriteIds = (file: string) => vaultEntries(file).filter((e) => e.favorite).map((e) => e.id);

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
      const [first, second] = await nonFavoritesShown(entries, 2);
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
      expect(favoriteIds(file)).toEqual(expect.arrayContaining([first.id, second.id]));
    });

    it('US-17 AC1: Save a copy as… writes the vault to a file picked in the system picker, and FevLock goes on with it', async () => {
      const [later] = await nonFavoritesShown(entries, 1);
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
      await expect(recoveryDialog.root()).not.toBeExisting();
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

    it('US-17 AC4: the background lock first saves once more; with the cause gone the change is saved, and no recovery copy is written @slow', async () => {
      vaultFolderReadOnly(true);
      await addEntry(NEW_TITLE);
      await saveProblems.waitForProblem('io');

      const away = await pressHome();
      vaultFolderReadOnly(false);
      await pauseUntil(away, BACKGROUND_LOCK_MS + 5000);

      // Still in the background: the vault was locked, and saved before that.
      const saved = opened(checkVault(pullAppFile(vaultPath)));
      expect(saved).toMatchObject({ vaultId: before.vaultId, entries: 21 });
      expect(saved.titles).toContain(NEW_TITLE);
      expect(recoveryCopies()).toEqual([]);
      await returnToApp();
      await expect(unlock.root()).toBeDisplayed();
      await unlock.unlockWith(TEST_PASSWORD);
      await expect(recoveryDialog.root()).not.toBeExisting();
      await expect(main.count()).toHaveText('21');
      await expect(saveProblems.banner()).not.toBeExisting();
    });

    it('US-17 AC4, US-02 AC11: when that save fails too, the background lock writes a recovery copy, and the next unlock offers to restore it @slow', async () => {
      vaultFolderReadOnly(true);
      await addEntry(NEW_TITLE);
      await saveProblems.waitForProblem('io');

      const away = await pressHome();
      await pauseUntil(away, BACKGROUND_LOCK_MS + 5000);

      // Still in the background: the vault file is the old version, and the recovery copy
      // (same vault, same key) holds the change.
      expectOldVersionOnDisk();
      expect(recoveryCopies()).toEqual([`${before.vaultId}.fevlock`]);
      const copy = opened(checkVault(pullAppFile(recoveryCopyOf(before.vaultId))));
      expect(copy).toMatchObject({ vaultId: before.vaultId, entries: 21 });
      expect(copy.titles).toContain(NEW_TITLE);
      await returnToApp();
      await expect(unlock.root()).toBeDisplayed();

      vaultFolderReadOnly(false);
      await unlock.unlockWith(TEST_PASSWORD);

      await expect(recoveryDialog.root()).toBeDisplayed();
      await expect(recoveryDialog.title()).toHaveText('Restore unsaved changes?');
      // Behind the question, the list shows the vault file.
      await expect(main.count()).toHaveText('20');
      await recoveryDialog.restore().click();

      await expect(recoveryDialog.root()).not.toBeExisting();
      await expect(main.count()).toHaveText('21');
      expect(await listTitles()).toContain(NEW_TITLE);
      const restored = opened(checkVault(pullAppFile(vaultPath)));
      expect(restored).toMatchObject({ vaultId: before.vaultId, entries: 21 });
      expect(restored.titles).toContain(NEW_TITLE);
      // In app storage the recovery copy is deleted once used (TD-02).
      expect(recoveryCopies()).toEqual([]);
    });
  });

  describe('a picker file deleted or changed outside FevLock', () => {
    const PICKED = 'Picked.fevlock';
    /** The file as it was picked: the version FevLock opened. */
    let source: string;
    let before: Extract<VaultReport, { ok: true }>;
    let entries: VaultEntry[];

    beforeEach(async () => {
      clearDownloads();
      source = await startWithPickedVault({ fileName: PICKED });
      before = opened(checkVault(source));
      entries = vaultEntries(source);
    });
    after(() => clearDownloads());

    const pickedSha = () => deviceSha256(`${DOWNLOADS}/${PICKED}`);

    /** A change that is saved to the picked file; returns when the file holds it. */
    async function savedChange(title: string): Promise<void> {
      const was = pickedSha();
      await toggleHeart(title);
      await browser.waitUntil(() => pickedSha() !== was, { timeout: 5000, timeoutMsg: 'The change was not saved to the picked file' });
    }

    /** FevLock saved a change (`first`); then the file got the older version from outside, and
     *  FevLock tried to save another change (`second`): the conflict. Returns the file's SHA-256
     *  after the outside change. */
    async function conflictAfterOutsideChange(first: VaultEntry, second: VaultEntry): Promise<string> {
      await savedChange(first.title);
      rewriteInDownloads(PICKED, source);
      const outside = sha256File(source);
      expect(pickedSha()).toBe(outside);
      await toggleHeart(second.title);
      await expect(saveProblems.conflictDialog()).toBeDisplayed();
      return outside;
    }

    it('US-17 AC5: a picker file deleted while the vault is open shows "moved or deleted", no file is made, and Save a copy as… keeps the changes', async () => {
      const [first] = await nonFavoritesShown(entries, 1);
      removeFromDownloads(PICKED);

      await toggleHeart(first.title);

      await saveProblems.waitForProblem('missing');
      await expect(saveProblems.message()).toHaveText('The vault file was moved or deleted');
      await expect(saveProblems.saveHere()).toHaveText('Save it here again');
      await expect(saveProblems.saveCopy()).toHaveText('Save a copy as…');
      await expect(saveProblems.retry()).not.toBeExisting();
      expect(downloadsVaults()).toEqual([]);

      await saveProblems.saveCopy().click();
      await saveToDownloads('Found again.fevlock');

      await saveProblems.waitForSaved();
      const file = pullFromDownloads('Found again.fevlock');
      const copy = opened(checkVault(file));
      expect(copy).toMatchObject({ name: before.name, entries: 20, favorites: before.favorites + 1 });
      expect(favoriteIds(file)).toContain(first.id);
      expect(copy.vaultId).not.toBe(before.vaultId);
      expect(readAppConfig()?.vault).toMatchObject({ vaultId: copy.vaultId, fileName: 'Found again.fevlock' });
      expect(downloadsVaults()).toEqual(['Found again.fevlock']);
    });

    it('US-17 AC5: Save it here again writes the vault where the file was (Android 9, where a picked file has a path)', async function () {
      // On Android 10 and later the picked address ends with the file (SP7, improvement I-02).
      if (Number(adb.getprop('ro.build.version.sdk')) >= 29) this.skip();
      const [first] = await nonFavoritesShown(entries, 1);
      removeFromDownloads(PICKED);
      await toggleHeart(first.title);
      await saveProblems.waitForProblem('missing');

      await saveProblems.saveHere().click();

      await saveProblems.waitForSaved();
      const file = pullFromDownloads(PICKED);
      expect(opened(checkVault(file))).toMatchObject({ vaultId: before.vaultId, entries: 20, favorites: before.favorites + 1 });
      expect(favoriteIds(file)).toContain(first.id);
    });

    it('US-17 AC6: a change after the file was changed outside FevLock opens the dialog by itself; Cancel writes nothing and the vault stays not saved', async () => {
      const [first, second] = await nonFavoritesShown(entries, 2);
      const outside = await conflictAfterOutsideChange(first, second);

      await expect(saveProblems.conflictTitle()).toHaveText('This vault was changed outside FevLock');
      await expect(saveProblems.conflictOverwrite()).toHaveText('Overwrite with my version');
      await expect(saveProblems.conflictSaveCopy()).toHaveText('Save my version as a copy');
      await expect(saveProblems.conflictCancel()).toHaveText('Cancel');
      expect(pickedSha()).toBe(outside);

      await saveProblems.conflictCancel().click();

      await expect(saveProblems.conflictDialog()).not.toBeExisting();
      await saveProblems.waitForProblem('conflict');
      await expect(saveProblems.message()).toHaveText('This vault was changed outside FevLock');
      await expect(saveProblems.resolve()).toHaveText('Resolve…');
      // The changes stay in the app; the file is byte-identical to the outside version.
      await expect(await entryList.heart(second.title)).toHaveAttribute('data-favorite', 'true');
      expect(pickedSha()).toBe(outside);
      // Resolve… asks again.
      await saveProblems.resolve().click();
      await expect(saveProblems.conflictDialog()).toBeDisplayed();
      await saveProblems.conflictCancel().click();
      expect(pickedSha()).toBe(outside);
    });

    it('US-17 AC6: Overwrite with my version writes the vault over the outside change', async () => {
      const [first, second] = await nonFavoritesShown(entries, 2);
      const outside = await conflictAfterOutsideChange(first, second);

      await saveProblems.conflictOverwrite().click();

      await expect(saveProblems.conflictDialog()).not.toBeExisting();
      await saveProblems.waitForSaved();
      expect(pickedSha()).not.toBe(outside);
      const file = pullFromDownloads(PICKED);
      expect(opened(checkVault(file))).toMatchObject({ vaultId: before.vaultId, entries: 20, favorites: before.favorites + 2 });
      expect(favoriteIds(file)).toEqual(expect.arrayContaining([first.id, second.id]));
    });

    it('US-17 AC6: Save my version as a copy writes the vault to a new file and goes on with it; the changed file stays as it is', async () => {
      const [first, second] = await nonFavoritesShown(entries, 2);
      const outside = await conflictAfterOutsideChange(first, second);

      await saveProblems.conflictSaveCopy().click();
      await saveToDownloads('My version.fevlock');

      await expect(saveProblems.conflictDialog()).not.toBeExisting();
      await saveProblems.waitForSaved();
      const file = pullFromDownloads('My version.fevlock');
      const copy = opened(checkVault(file));
      expect(copy).toMatchObject({ name: before.name, entries: 20, favorites: before.favorites + 2 });
      expect(favoriteIds(file)).toEqual(expect.arrayContaining([first.id, second.id]));
      expect(copy.vaultId).not.toBe(before.vaultId);
      expect(readAppConfig()?.vault).toMatchObject({ vaultId: copy.vaultId, fileName: 'My version.fevlock' });
      expect(pickedSha()).toBe(outside);
    });

    it('US-17 AC7: with nothing unsaved, an outside change shows "Vault changed outside FevLock" when the app comes back; Reload shows that version', async () => {
      const [first, second] = await nonFavoritesShown(entries, 2);
      await savedChange(first.title);
      rewriteInDownloads(PICKED, source);

      await pressHome();
      await browser.pause(1000);
      await returnToApp();

      await expect(saveProblems.externalBanner()).toBeDisplayed();
      await expect(saveProblems.externalBanner()).toHaveText(expect.stringContaining('Vault changed outside FevLock'));
      await saveProblems.externalReload().click();

      await expect(saveProblems.externalBanner()).not.toBeExisting();
      await expect(saveProblems.banner()).not.toBeExisting();
      // The list shows the version from outside, and Reload wrote nothing.
      await entryList.scrollTo(first.title);
      await expect(await entryList.heart(first.title)).toHaveAttribute('data-favorite', 'false');
      expect(pickedSha()).toBe(sha256File(source));
      // The next change is saved over that version, without a conflict.
      await savedChange(second.title);
      await expect(saveProblems.banner()).not.toBeExisting();
      const file = pullFromDownloads(PICKED);
      expect(opened(checkVault(file))).toMatchObject({ vaultId: before.vaultId, favorites: before.favorites + 1 });
      expect(favoriteIds(file)).toContain(second.id);
      expect(favoriteIds(file)).not.toContain(first.id);
    });

    it('US-17 AC7: Reload of a file the vault key cannot open locks the vault and asks for the password', async () => {
      const other = testVault(20, { seed: 2 });
      const otherReport = opened(checkVault(other));
      rewriteInDownloads(PICKED, other);

      await pressHome();
      await browser.pause(1000);
      await returnToApp();
      await saveProblems.externalReload().click();

      await expect(unlock.root()).toBeDisplayed();
      await expect(unlock.notice()).toHaveText("The vault file changed and couldn't be reloaded. Unlock it again to see the new version.");
      expect(pickedSha()).toBe(sha256File(other));
      await unlock.unlockWith(TEST_PASSWORD);
      expect((await listTitles()).sort()).toEqual([...otherReport.titles].sort());
    });
  });
});
