import { readFileSync } from 'node:fs';
import { adb } from '../support/adb.ts';
import {
  appInForeground, BACKGROUND_LOCK_MS, clearDownloads, DOWNLOADS, downloadsVaults, launchApp, pauseUntil,
  persistedPermission, placeInAppStorage, pullFromDownloads, pushToDownloads, readAppConfig, relaunchApp,
  seedVault, startFresh, startWithPickedVault, startWithVault,
} from '../support/app.ts';
import { config } from '../support/config.ts';
import { systemBack, toWebview } from '../support/contexts.ts';
import {
  recoveryCopies, recoveryCopyOf, removeAppFile, removeFromDownloads, vaultFolderFiles,
} from '../support/faults.ts';
import { cancelPicker, createFileName, pickFromDownloads, saveToDownloads } from '../support/picker.ts';
import {
  entryList, main, phoneVaults, recoveryDialog, saveProblems, unlock, vaultMissing, welcome,
} from '../support/screens/index.ts';
import {
  checkVault, deviceSha256, pullAppFile, sha256File, TEST_PASSWORD, testVault, vaultEntries, vaultIdOf,
  type VaultEntry,
} from '../support/vault.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Every file in the app's `vaults/` folder with its SHA-256, to show that none changed. */
const vaultFolder = () => vaultFolderFiles().sort().map((name) => [name, deviceSha256(`vaults/${name}`, true)]);

describe('US-18 Get back to a vault on Android @access', () => {
  describe('vaults on this phone', () => {
    // Besides the remembered vault (E2E.fevlock, "Test vault (20)"), two vaults created on the
    // phone before, and files that are not to be listed: a backup and a temporary file, a
    // file that is not a vault, and a recovery copy.
    const work = () => testVault(6, { seed: 2 });
    const old = () => testVault(3, { seed: 3 });

    beforeEach(async () => {
      await startFresh({ launch: false });
      seedVault(testVault(20), 'E2E');
      placeInAppStorage(work(), 'Work.fevlock', { changedAgo: 2 * HOUR });
      placeInAppStorage(old(), 'Old.fevlock', { changedAgo: 3 * DAY });
      placeInAppStorage(work(), 'Work.fevlock.bak');
      placeInAppStorage(work(), 'Work.fevlock.tmp');
      placeInAppStorage(Buffer.from('not a vault'), 'Notes.fevlock');
      const stray = testVault(4, { seed: 4 });
      adb.pushToApp(config.appId, stray, recoveryCopyOf(vaultIdOf(readFileSync(stray))));
      await launchApp();
      await toWebview();
    });

    after(() => clearDownloads());

    it('US-18 AC1, AC2, AC3: Open another vault lists the other vaults stored in the app, newest first, with when each was last changed', async () => {
      await unlock.openOther().click();

      await expect(phoneVaults.root()).toBeDisplayed();
      await expect(phoneVaults.title()).toHaveText('Vaults on this phone');
      // Not the remembered vault, the backup and temporary files, the file that is not a vault
      // or the recovery copy.
      expect(await phoneVaults.shown()).toEqual([
        { name: 'Work', changed: '2h ago' },
        { name: 'Old', changed: '3d ago' },
      ]);
      await expect(phoneVaults.browse()).toHaveText('Browse files…');
    });

    it('US-18 AC4, AC9: a vault chosen from the list becomes the remembered vault, and no vault file changes', async () => {
      const before = vaultFolder();
      await unlock.openOther().click();

      await phoneVaults.row('Old.fevlock').click();

      await expect(unlock.vaultName()).toHaveText('Old');
      await expect(unlock.password()).toBeFocused();
      const remembered = readAppConfig()?.vault as { path: string; vaultId: string; displayName: string };
      expect(remembered.path).toMatch(/\/vaults\/Old\.fevlock$/);
      expect(remembered.vaultId).toBe(vaultIdOf(readFileSync(old())));
      expect(remembered.displayName).toBe('Old');
      expect(vaultFolder()).toEqual(before);
    });

    it('US-18 AC5: a vault chosen from the list is saved in its place in app storage, and its recovery copy is found by its vault id', async () => {
      const vaultId = vaultIdOf(readFileSync(old()));
      await unlock.openOther().click();
      await phoneVaults.row('Old.fevlock').click();
      await unlock.unlockWith(TEST_PASSWORD);
      const [first] = vaultEntries(old());

      await entryList.toggleHeart(first.title);

      // Saved in place with the version before kept as `.bak`, and no recovery copy written
      // (TD-02 A; a picker file would have one).
      const savedFavorite = () => vaultEntries(pullAppFile('vaults/Old.fevlock')).find((e) => e.id === first.id)?.favorite;
      await browser.waitUntil(async () => savedFavorite() === !first.favorite, {
        timeout: 5000,
        timeoutMsg: 'The change was not saved to vaults/Old.fevlock',
      });
      expect(vaultFolderFiles()).toContain('Old.fevlock.bak');
      expect(recoveryCopies()).not.toContain(`${vaultId}.fevlock`);

      // A recovery copy that is the next version of the file: the saved version becomes the
      // copy, and the version before goes back in place.
      await main.lockVault();
      adb.runAs(config.appId, `cp vaults/Old.fevlock ${recoveryCopyOf(vaultId)} && cp vaults/Old.fevlock.bak vaults/Old.fevlock`);
      await unlock.unlockWith(TEST_PASSWORD);
      await expect(recoveryDialog.root()).toBeDisplayed();
      await expect(recoveryDialog.saveCopy()).not.toBeExisting();
    });

    it('US-18 AC6: Browse files… opens the system picker, and the picked file becomes the remembered vault', async () => {
      const second = testVault(5, { seed: 5 });
      pushToDownloads(second, 'Second.fevlock');
      await unlock.openOther().click();

      await phoneVaults.browse().click();
      await pickFromDownloads('Second.fevlock');

      await expect(unlock.vaultName()).toHaveText('Second');
      const remembered = readAppConfig()?.vault as { path: string; vaultId: string };
      expect(remembered.path).toMatch(/^content:\/\//);
      expect(remembered.vaultId).toBe(vaultIdOf(readFileSync(second)));
    });

    it('US-18 AC8: Cancel and back return to the unlock screen, and the remembered vault stays', async () => {
      const before = readAppConfig();
      await unlock.openOther().click();

      await phoneVaults.cancel().click();
      await expect(unlock.vaultName()).toHaveText('Test vault (20)');

      await unlock.openOther().click();
      await expect(phoneVaults.root()).toBeDisplayed();
      await systemBack();
      await expect(unlock.vaultName()).toHaveText('Test vault (20)');
      expect(await appInForeground()).toBe(true);
      expect(readAppConfig()).toEqual(before);
    });

    it('US-18 AC1: "Vault file not found" lists the vaults too', async () => {
      removeAppFile('vaults/E2E.fevlock');
      await relaunchApp();
      await expect(vaultMissing.root()).toBeDisplayed();

      await vaultMissing.openOther().click();

      expect((await phoneVaults.shown()).map((v) => v.name)).toEqual(['Work', 'Old']);
    });

    it('US-18 AC1: with no vault remembered, Open existing vault on the welcome screen lists every vault stored in the app', async () => {
      removeAppFile('config.json');
      await relaunchApp();

      await welcome.openButton().click();

      expect((await phoneVaults.shown()).map((v) => v.name)).toEqual(['E2E', 'Work', 'Old']);
    });
  });

  describe('saving a deleted picker file again @save-problems', () => {
    // Android 9 keeps FevLock's permission with the address, and Save it here again writes the
    // file again (AC 10): `US-17 AC5: Save it here again …` in the US-17 spec.
    before(function () {
      if (Number(adb.getprop('ro.build.version.sdk')) < 29) this.skip();
    });

    const PICKED = 'Picked.fevlock';
    let source: string;
    let shown: VaultEntry[];

    beforeEach(async () => {
      clearDownloads();
      source = await startWithPickedVault({ fileName: PICKED });
      const titles = await entryList.titles();
      shown = vaultEntries(source).filter((e) => titles.includes(e.title));
    });
    after(() => clearDownloads());

    /** The heart of `entry` as saved in a vault file. */
    const favoriteIn = (file: string, entry: VaultEntry) => vaultEntries(file).find((e) => e.id === entry.id)?.favorite;
    const pickedSha = () => deviceSha256(`${DOWNLOADS}/${PICKED}`);

    /** Another app deletes the picked file, then a change cannot be saved: "moved or deleted".
     *  FevLock keeps its permission for the address, but on Android 10 and later the address
     *  ends with the file, so it cannot be written again (AC 11). */
    async function deletedThenChanged(entry: VaultEntry): Promise<void> {
      removeFromDownloads(PICKED);
      await entryList.toggleHeart(entry.title);
      await saveProblems.waitForProblem('missing');
    }

    it('US-18 AC11, AC12, AC13: Save it again… opens the "create file" picker with the old name; the vault is saved there with its vault id, and FevLock goes on with the new file', async () => {
      const [first, second] = shown;
      const oldAddress = (readAppConfig()?.vault as { path: string }).path;
      const vaultId = vaultIdOf(readFileSync(source));
      await deletedThenChanged(first);
      await expect(saveProblems.saveAgain()).toHaveText('Save it again…');
      await expect(saveProblems.saveHere()).not.toBeExisting();

      await saveProblems.saveAgain().click();
      expect(await createFileName()).toBe(PICKED);
      await saveToDownloads(PICKED);

      // The same vault, with the change; the recovery copy was written first, the same version.
      await saveProblems.waitForSaved();
      expect(downloadsVaults()).toEqual([PICKED]);
      const file = pullFromDownloads(PICKED);
      expect(checkVault(file)).toMatchObject({ ok: true, vaultId });
      expect(favoriteIn(file, first)).toBe(!first.favorite);
      expect(sha256File(pullAppFile(recoveryCopyOf(vaultId)))).toBe(sha256File(file));
      // Remembered, with a lasting read/write permission; the old address's permission is given back.
      const remembered = readAppConfig()?.vault as { path: string; vaultId: string; fileName: string };
      expect(remembered.path).toMatch(/^content:\/\//);
      expect(remembered.path).not.toBe(oldAddress);
      expect(remembered).toMatchObject({ vaultId, fileName: PICKED });
      expect(persistedPermission(remembered.path)).toBe(3);
      expect(persistedPermission(oldAddress)).toBe(0);

      // Later changes are saved there, and after a restart it is the vault to unlock.
      const was = pickedSha();
      await entryList.toggleHeart(second.title);
      await browser.waitUntil(() => pickedSha() !== was, { timeout: 5000, timeoutMsg: 'The change was not saved to the new file' });
      expect(favoriteIn(pullFromDownloads(PICKED), second)).toBe(!second.favorite);
      await relaunchApp();
      await unlock.unlockWith(TEST_PASSWORD);
      expect(await main.countValue()).toBe(20);
    });

    it('US-18 AC14: cancelling the picker writes nothing; the banner stays, the change not saved', async () => {
      const [first] = shown;
      await deletedThenChanged(first);

      await saveProblems.saveAgain().click();
      await cancelPicker();

      await expect(saveProblems.banner()).toHaveAttribute('data-kind', 'missing');
      await expect(saveProblems.saveAgain()).toBeEnabled();
      expect(downloadsVaults()).toEqual([]);
    });

    it('US-18 AC16: the background lock waits while that picker is open @slow', async () => {
      const [first] = shown;
      await deletedThenChanged(first);

      await saveProblems.saveAgain().click();
      const opened = Date.now();
      await createFileName();
      await pauseUntil(opened, BACKGROUND_LOCK_MS + 5000);
      await cancelPicker();

      await expect(main.root()).toBeDisplayed();
      expect(await unlock.root().isExisting()).toBe(false);
      await expect(saveProblems.banner()).toHaveAttribute('data-kind', 'missing');
    });
  });

  it('US-18 AC7: with no other vault stored in the app, Open another vault opens the system picker straight away', async () => {
    await startWithVault({ unlocked: false });

    await unlock.openOther().click();

    await cancelPicker();
    await expect(unlock.vaultName()).toHaveText('Test vault (20)');
    await expect(phoneVaults.root()).not.toBeExisting();
  });
});
