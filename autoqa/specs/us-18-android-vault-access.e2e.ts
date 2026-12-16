import { readFileSync } from 'node:fs';
import { adb } from '../support/adb.ts';
import {
  appInForeground, clearDownloads, launchApp, placeInAppStorage, pushToDownloads, readAppConfig, relaunchApp,
  seedVault, startFresh, startWithVault,
} from '../support/app.ts';
import { config } from '../support/config.ts';
import { systemBack, toWebview } from '../support/contexts.ts';
import { recoveryCopies, recoveryCopyOf, removeAppFile, vaultFolderFiles } from '../support/faults.ts';
import { cancelPicker, pickFromDownloads } from '../support/picker.ts';
import {
  entryList, main, phoneVaults, recoveryDialog, unlock, vaultMissing, welcome,
} from '../support/screens/index.ts';
import { deviceSha256, pullAppFile, TEST_PASSWORD, testVault, vaultEntries, vaultIdOf } from '../support/vault.ts';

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

  it('US-18 AC7: with no other vault stored in the app, Open another vault opens the system picker straight away', async () => {
    await startWithVault({ unlocked: false });

    await unlock.openOther().click();

    await cancelPicker();
    await expect(unlock.vaultName()).toHaveText('Test vault (20)');
    await expect(phoneVaults.root()).not.toBeExisting();
  });
});
