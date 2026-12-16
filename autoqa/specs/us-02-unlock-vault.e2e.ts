import { readFileSync } from 'node:fs';
import {
  clearDownloads, DOWNLOADS, downloadsVaults, launchApp, pullFromDownloads, pushToDownloads, readAppConfig, relaunchApp,
  rememberedVaultPath, seedVault, startFresh, startWithPickedVault, startWithVault,
} from '../support/app.ts';
import { toWebview } from '../support/contexts.ts';
import {
  recoveryCopies, recoveryCopyOf, removeAppFile, removeFromDownloads, rewriteInDownloads, vaultFolderFiles,
} from '../support/faults.ts';
import { badVaults, makeBadVault, type BadVaultKind } from '../support/fixtures.ts';
import { cancelPicker, pickFromDownloads, saveToDownloads } from '../support/picker.ts';
import {
  entryList, main, recoveryDialog, saveProblems, unlock, vaultMissing, welcome,
} from '../support/screens/index.ts';
import { savedTodayPattern } from '../support/times.ts';
import {
  checkVault, deviceSha256, pullAppFile, sha256File, TEST_PASSWORD, testVault, vaultEntries, vaultIdOf,
  type VaultEntry,
} from '../support/vault.ts';

describe('US-02 Unlock a vault @access', () => {
  describe('with a remembered vault', () => {
    let source: string;

    beforeEach(async () => {
      source = testVault(20);
      await startFresh({ launch: false });
      seedVault(source, 'E2E');
      await launchApp();
      await toWebview();
    });

    it('US-02 AC1: the unlock screen shows the vault name, with the password field focused @smoke', async () => {
      await expect(unlock.vaultName()).toHaveText('Test vault (20)');
      await expect(unlock.password()).toBeFocused();
    });

    it('US-02 AC2: the correct password opens the entry list @smoke', async () => {
      await unlock.unlockWith(TEST_PASSWORD);
      expect(await main.countValue()).toBe(20);
      // Unlocking reads the file; it must not rewrite it.
      const onDevice = checkVault(pullAppFile('vaults/E2E.fevlock'));
      const original = checkVault(source);
      expect(onDevice).toEqual(original);
    });

    it('US-02 AC3: a wrong password shakes the field, shows the error and clears the field @smoke', async () => {
      // The shake class lasts 300 ms: record it with a watcher instead of polling for it.
      await browser.execute(() => {
        const w = window as unknown as { sawShake: boolean };
        w.sawShake = false;
        new MutationObserver(() => { if (document.querySelector('.shake')) w.sawShake = true; })
          .observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
      });
      await unlock.submitPassword('CANARY-wrong-0000');
      await expect(unlock.error()).toHaveText('Wrong master password');
      await expect(unlock.password()).toHaveValue('');
      await expect(unlock.password()).toBeFocused();
      await expect(unlock.root()).toBeDisplayed();
      expect(await browser.execute(() => (window as unknown as { sawShake: boolean }).sawShake)).toBe(true);
    });
  });

  it('US-02 AC10: while the key is derived, progress is shown and the page keeps drawing @timing', async () => {
    // Slow key settings (within the safe limits): about a second of derivation to watch.
    await startWithVault({ count: 5, unlocked: false, kdf: 'slow' });
    // Watch from inside the page: the longest gap between frames while the progress is shown.
    await browser.execute(() => {
      const w = window as unknown as { unlockWatch: { sawProgress: boolean; maxGap: number; ms: number } };
      w.unlockWatch = { sawProgress: false, maxGap: 0, ms: 0 };
      let last = 0, start = 0;
      const tick = (now: number) => {
        const busy = document.querySelector('[data-testid="unlock-progress"]');
        if (busy) {
          w.unlockWatch.sawProgress = true;
          if (last) w.unlockWatch.maxGap = Math.max(w.unlockWatch.maxGap, now - last);
          if (!start) start = now;
          w.unlockWatch.ms = now - start;
        }
        last = busy ? now : 0;
        if (!document.querySelector('[data-testid="screen-main"]')) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

    await unlock.unlockWith(TEST_PASSWORD);

    const watch = await browser.execute(() => (window as unknown as { unlockWatch: { sawProgress: boolean; maxGap: number; ms: number } }).unlockWatch);
    expect(watch.sawProgress).toBe(true);
    // Long enough to tell: measured about 0.9 s on the API 37 emulator.
    expect(watch.ms).toBeGreaterThan(500);
    // A blocked page would show one gap as long as the derivation; measured at most 150 ms.
    expect(watch.maxGap).toBeLessThan(400);
  });

  describe('opening a file that is not a usable vault', () => {
    const messages = {
      NotAVault: "This file can't be opened as a FevLock vault",
      NewerVersion: 'This vault was made with a newer version of FevLock',
      UnsupportedSettings: "This vault uses settings this version of FevLock doesn't support",
    } as const;
    const ac = { NotAVault: 'AC5', NewerVersion: 'AC6', UnsupportedSettings: 'AC7' } as const;

    beforeEach(async () => {
      clearDownloads();
      await startFresh();
      await toWebview();
    });
    after(() => clearDownloads());

    for (const kind of Object.keys(badVaults) as BadVaultKind[]) {
      const expected = badVaults[kind].expect;
      it(`US-02 ${ac[expected]}, AC8: ${kind} shows "${messages[expected]}" and the file is unchanged`, async () => {
        const fileName = `${kind}.fevlock`;
        const path = pushToDownloads(makeBadVault(readFileSync(testVault(20)), kind), fileName);
        const before = deviceSha256(path);

        await welcome.openButton().click();
        await pickFromDownloads(fileName);
        await expect(welcome.error()).toHaveText(messages[expected]);
        expect(deviceSha256(path)).toBe(before);
      });
    }
  });

  describe('on Android @android-platform', () => {
    beforeEach(() => clearDownloads());
    after(() => clearDownloads());

    it('US-02 AC9: Open another vault takes a file from the system picker, and it becomes the remembered vault', async () => {
      await startWithVault({ unlocked: false });
      const first = rememberedVaultPath();
      const firstHash = deviceSha256(first, true);
      const second = testVault(5);
      pushToDownloads(second, 'Second.fevlock');
      await expect(unlock.vaultName()).toHaveText('Test vault (20)');

      await unlock.openOther().click();
      await pickFromDownloads('Second.fevlock');

      // Until the first unlock the app knows only the file's name.
      await expect(unlock.vaultName()).toHaveText('Second');
      await unlock.unlockWith(TEST_PASSWORD);
      expect(await main.countValue()).toBe(5);
      await main.lockVault();
      await expect(unlock.vaultName()).toHaveText('Test vault (5)');
      const remembered = readAppConfig()?.vault as { path: string; vaultId: string; fileName?: string };
      expect(remembered.path).toMatch(/^content:\/\//);
      expect(remembered.fileName).toBe('Second.fevlock');
      expect(remembered.vaultId).toBe(vaultIdOf(readFileSync(second)));
      // The vault opened before is left as it was.
      expect(deviceSha256(first, true)).toBe(firstHash);
    });
  });

  describe('vault file gone @save-problems', () => {
    beforeEach(() => clearDownloads());
    after(() => clearDownloads());

    it('US-02 AC4: a picked vault file deleted while locked shows "Vault file not found" with Save recovery copy as…, which saves the last changes to a new file', async () => {
      const source = await startWithPickedVault();
      const vaultId = vaultIdOf(readFileSync(source));
      const shown = await entryList.titles();
      const entry = vaultEntries(source).find((e) => !e.favorite && shown.includes(e.title));
      if (!entry) throw new Error('No non-favorite entry on screen');
      // A saved change: a picker file's save writes its recovery copy first (TD-02 B).
      const picked = `${DOWNLOADS}/Picked.fevlock`;
      const was = deviceSha256(picked);
      await (await entryList.heart(entry.title)).click();
      await browser.waitUntil(() => deviceSha256(picked) !== was, { timeout: 5000, timeoutMsg: 'The change was not saved' });
      await main.lockVault();
      removeFromDownloads('Picked.fevlock');

      await relaunchApp();

      await expect(vaultMissing.root()).toBeDisplayed();
      await expect(vaultMissing.title()).toHaveText('Vault file not found');
      await expect(vaultMissing.path()).toHaveText('Picked.fevlock');
      await expect(vaultMissing.openOther()).toBeDisplayed();
      await expect(vaultMissing.createNew()).toBeDisplayed();
      await expect(vaultMissing.saveRecovery()).toHaveText('Save recovery copy as…');
      // AC 8: nothing is written in place of the missing file.
      expect(downloadsVaults()).toEqual([]);

      await vaultMissing.saveRecovery().click();
      await saveToDownloads('Recovered.fevlock');

      // The saved copy is the remembered vault, with the change.
      await expect(unlock.root()).toBeDisplayed();
      expect(readAppConfig()?.vault).toMatchObject({ vaultId, fileName: 'Recovered.fevlock' });
      const file = pullFromDownloads('Recovered.fevlock');
      expect(checkVault(file)).toMatchObject({ ok: true, vaultId, entries: 20 });
      expect(vaultEntries(file).find((e) => e.id === entry.id)?.favorite).toBe(true);
      await unlock.unlockWith(TEST_PASSWORD);
      await entryList.scrollTo(entry.title);
      await expect(await entryList.heart(entry.title)).toHaveAttribute('data-favorite', 'true');
    });

    it('US-02 AC4: a vault file in app storage that is gone shows "Vault file not found" without Save recovery copy as…', async () => {
      await startWithVault({ unlocked: false });
      const path = rememberedVaultPath();
      removeAppFile(path);

      await relaunchApp();

      await expect(vaultMissing.root()).toBeDisplayed();
      await expect(vaultMissing.path()).toHaveText(path);
      await expect(vaultMissing.openOther()).toBeDisplayed();
      await expect(vaultMissing.createNew()).toBeDisplayed();
      await expect(vaultMissing.saveRecovery()).not.toBeExisting();
      // AC 8: nothing is written in place of the missing file.
      expect(vaultFolderFiles()).toEqual([]);
    });
  });

  // A picker file's every save writes its recovery copy first, then the file (TD-02 B), so
  // the copy is the file's version. A version from outside, written into the file in place
  // while the vault is locked, makes the other two cases: the version FevLock opened makes
  // the copy the file's next version (the state a failed picker write leaves); after two
  // saves it is neither the copy nor its parent ("changed since"). The background lock that
  // writes a recovery copy for a failed save is tested with US-17 AC 4.
  describe('recovery copies @save-problems', () => {
    const PICKED = 'Picked.fevlock';
    const picked = `${DOWNLOADS}/${PICKED}`;
    /** The file as it was picked: the version FevLock opened. */
    let source: string;
    let vaultId: string;
    let entries: VaultEntry[];

    beforeEach(async () => {
      clearDownloads();
      source = await startWithPickedVault({ fileName: PICKED });
      vaultId = vaultIdOf(readFileSync(source));
      entries = vaultEntries(source);
    });
    after(() => clearDownloads());

    /** `count` entries on screen that are not favorites. */
    async function notFavorites(count: number): Promise<VaultEntry[]> {
      const shown = await entryList.titles();
      const found = entries.filter((e) => !e.favorite && shown.includes(e.title));
      if (found.length < count) throw new Error(`Only ${found.length} non-favorite entries on screen`);
      return found.slice(0, count);
    }

    /** Makes the entry a favorite; returns when the picked file holds the change. */
    async function savedFavorite(title: string): Promise<void> {
      const was = deviceSha256(picked);
      await entryList.scrollTo(title);
      await (await entryList.heart(title)).click();
      await browser.waitUntil(() => deviceSha256(picked) !== was, { timeout: 5000, timeoutMsg: 'The change was not saved' });
    }

    /** Locks, writes the version FevLock opened into the picked file, and unlocks. */
    async function unlockAfterOutsideWrite(): Promise<void> {
      await main.lockVault();
      rewriteInDownloads(PICKED, source);
      await unlock.unlockWith(TEST_PASSWORD);
    }

    /** Waits until the row's heart shows `favorite` (the list loads after the screen). */
    async function expectFavorite(title: string, favorite: boolean): Promise<void> {
      await entryList.scrollTo(title);
      await expect(await entryList.heart(title)).toHaveAttribute('data-favorite', String(favorite));
    }
    const favoriteIds = (file: string) => vaultEntries(file).filter((e) => e.favorite).map((e) => e.id);

    it('US-02 AC11: a recovery copy of the same version as the vault file asks nothing', async () => {
      const [entry] = await notFavorites(1);
      await savedFavorite(entry.title);
      expect(recoveryCopies()).toEqual([`${vaultId}.fevlock`]);
      expect(deviceSha256(recoveryCopyOf(vaultId), true)).toBe(deviceSha256(picked));

      await main.lockVault();
      await unlock.unlockWith(TEST_PASSWORD);

      await expect(recoveryDialog.root()).not.toBeExisting();
      await expectFavorite(entry.title, true);
    });

    it('US-02 AC11: a newer recovery copy asks "Restore unsaved changes from <date, time>?"; Restore saves it to the vault file', async () => {
      const [entry] = await notFavorites(1);
      await savedFavorite(entry.title);

      await unlockAfterOutsideWrite();

      await expect(recoveryDialog.root()).toBeDisplayed();
      await expect(recoveryDialog.title()).toHaveText('Restore unsaved changes?');
      await expect(recoveryDialog.message()).toHaveText(new RegExp(`^Restore unsaved changes from ${await savedTodayPattern()}\\?$`));
      await expect(recoveryDialog.discard()).toHaveText('Discard');
      await expect(recoveryDialog.restore()).toHaveText('Restore');
      await expect(recoveryDialog.saveCopy()).not.toBeExisting();

      await recoveryDialog.restore().click();

      await expect(recoveryDialog.root()).not.toBeExisting();
      await expectFavorite(entry.title, true);
      await expect(saveProblems.banner()).not.toBeExisting();
      const file = pullFromDownloads(PICKED);
      expect(checkVault(file)).toMatchObject({ ok: true, vaultId, entries: 20 });
      expect(favoriteIds(file)).toContain(entry.id);
      // The restoring save wrote the recovery copy again: the next unlock asks nothing.
      await main.lockVault();
      await unlock.unlockWith(TEST_PASSWORD);
      await expect(recoveryDialog.root()).not.toBeExisting();
    });

    it('US-02 AC11: Discard leaves the vault file as it is, and the next unlock asks nothing', async () => {
      const [entry] = await notFavorites(1);
      await savedFavorite(entry.title);
      await unlockAfterOutsideWrite();
      await expect(recoveryDialog.root()).toBeDisplayed();

      await recoveryDialog.discard().click();

      await expect(recoveryDialog.root()).not.toBeExisting();
      await expectFavorite(entry.title, false);
      expect(deviceSha256(picked)).toBe(sha256File(source));
      await main.lockVault();
      await unlock.unlockWith(TEST_PASSWORD);
      await expect(recoveryDialog.root()).not.toBeExisting();
      expect(recoveryCopies()).toEqual([]);
    });

    it('US-02 AC11: a recovery copy when the vault file changed since asks with Restore anyway, Save as a copy and Discard; Restore anyway saves it over the file', async () => {
      const [first, second] = await notFavorites(2);
      await savedFavorite(first.title);
      await savedFavorite(second.title);

      await unlockAfterOutsideWrite();

      await expect(recoveryDialog.root()).toBeDisplayed();
      await expect(recoveryDialog.title()).toHaveText('Unsaved changes found');
      await expect(recoveryDialog.message()).toHaveText(
        new RegExp(`^Unsaved changes from ${await savedTodayPattern()} were found, but the vault was changed since\\.$`),
      );
      await expect(recoveryDialog.discard()).toHaveText('Discard');
      await expect(recoveryDialog.saveCopy()).toHaveText('Save as a copy');
      await expect(recoveryDialog.restore()).toHaveText('Restore anyway');

      await recoveryDialog.restore().click();

      await expect(recoveryDialog.root()).not.toBeExisting();
      await expectFavorite(first.title, true);
      await expectFavorite(second.title, true);
      const file = pullFromDownloads(PICKED);
      expect(checkVault(file)).toMatchObject({ ok: true, vaultId, entries: 20 });
      expect(favoriteIds(file)).toEqual(expect.arrayContaining([first.id, second.id]));
    });

    it('US-02 AC11: Save as a copy writes the recovery copy to a new file that FevLock goes on with; the vault file stays as it is', async () => {
      const [first, second] = await notFavorites(2);
      await savedFavorite(first.title);
      await savedFavorite(second.title);
      await unlockAfterOutsideWrite();
      await expect(recoveryDialog.root()).toBeDisplayed();

      // Leaving the picker keeps the question.
      await recoveryDialog.saveCopy().click();
      await cancelPicker();
      await expect(recoveryDialog.root()).toBeDisplayed();
      expect(downloadsVaults()).toEqual([PICKED]);

      await recoveryDialog.saveCopy().click();
      await saveToDownloads('Restored.fevlock');

      await expect(recoveryDialog.root()).not.toBeExisting();
      await expectFavorite(first.title, true);
      const file = pullFromDownloads('Restored.fevlock');
      const copy = checkVault(file);
      expect(copy).toMatchObject({ ok: true, entries: 20 });
      expect(favoriteIds(file)).toEqual(expect.arrayContaining([first.id, second.id]));
      // A copy is a new vault (TD-02), and the remembered one; the picked file is unchanged.
      const copyId = vaultIdOf(readFileSync(file));
      expect(copyId).not.toBe(vaultId);
      expect(readAppConfig()?.vault).toMatchObject({ vaultId: copyId, fileName: 'Restored.fevlock' });
      expect(deviceSha256(picked)).toBe(sha256File(source));
      expect(recoveryCopies()).not.toContain(`${vaultId}.fevlock`);
    });
  });
});
