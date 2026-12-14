import { appInForeground, pauseUntil, pressHome, rememberedVaultPath, returnToApp, startWithVault } from '../support/app.ts';
import { copiedBy, readClipboard, writeClipboard } from '../support/clipboard.ts';
import { systemBack } from '../support/contexts.ts';
import { tap } from '../support/gestures.ts';
import { details, entryForm, entryList, main, unlock } from '../support/screens/index.ts';
import { checkVault, pullAppFile, TEST_PASSWORD, vaultEntries, type VaultEntry } from '../support/vault.ts';

/** The e2e build locks after 60 s without input (the app: 5 minutes; plan T2). */
const IDLE_MS = 60_000;
/** Time in the background that locks the vault on Android (AC 3). */
const BACKGROUND_LOCK_MS = 30_000;

describe('US-03 Lock the vault @access', () => {
  let entries: VaultEntry[];

  beforeEach(async () => {
    entries = vaultEntries(await startWithVault());
  });

  it('US-03 AC1, US-16 AC8: Lock in the top app bar shows the unlock screen @smoke', async () => {
    await expect(main.lock()).toBeDisplayed();

    await main.lock().click();

    await expect(unlock.root()).toBeDisplayed();
    await expect(unlock.vaultName()).toHaveText('Test vault (20)');
    await expect(main.root()).not.toBeExisting();
  });

  describe('on Android @android-platform', () => {
    const savedVault = () => checkVault(pullAppFile(rememberedVaultPath()));

    /** A finger on the app bar's title: input for the idle timer, and nothing else.
     *  Returns when the touch was sent. */
    const touchTitle = async () => tap(await main.title());

    /** Copies the password of an entry that has one, from its details; returns it. */
    async function copyAPassword(): Promise<string> {
      await entryList.open(entries.find((e) => e.hasPassword)!.title);
      return copiedBy(() => details.copyPasswordLarge().click());
    }

    it('US-03 AC2: 60 s without input (the e2e build\'s idle time) locks; a touch starts the time again @slow', async () => {
      const unlockedAt = Date.now();
      await pauseUntil(unlockedAt, 40_000);
      const touchedAt = await touchTitle();

      // 95 s after the unlock, 55 s after the touch: still open.
      await pauseUntil(touchedAt, IDLE_MS - 5000);
      await expect(main.root()).toBeDisplayed();
      expect(await unlock.root().isExisting()).toBe(false);

      await unlock.root().waitForDisplayed({
        timeout: touchedAt + IDLE_MS + 7000 - Date.now(),
        timeoutMsg: 'Not locked 67 s after the last touch',
      });
    });

    it('US-03 AC3: 20 s in the background keeps the vault open; 35 s locks it @slow', async () => {
      let away = await pressHome();
      await pauseUntil(away, 20_000);
      await returnToApp();
      // A lock on return would come within moments.
      await browser.pause(1000);
      await expect(main.root()).toBeDisplayed();
      expect(await unlock.root().isExisting()).toBe(false);

      // Input first, so the idle time can't be what locks it.
      await touchTitle();
      away = await pressHome();
      await pauseUntil(away, BACKGROUND_LOCK_MS + 5000);
      await returnToApp();

      await expect(unlock.root()).toBeDisplayed();
    });

    it('US-03 AC4: form input that was not saved is gone after a lock @slow', async () => {
      const before = savedVault();
      const { title } = entries[0];
      await entryList.open(title);
      await details.edit().click();
      await entryForm.title().setValue('Unsaved title');

      const away = await pressHome();
      await pauseUntil(away, BACKGROUND_LOCK_MS + 5000);
      await returnToApp();
      await expect(unlock.root()).toBeDisplayed();
      await unlock.unlockWith(TEST_PASSWORD);

      expect(await entryForm.root().isExisting()).toBe(false);
      const titles = (await entryList.allRows()).map((r) => r.title);
      expect(titles).toContain(title);
      expect(titles).not.toContain('Unsaved title');
      expect(savedVault()).toEqual(before);
    });

    it('US-03 AC5, US-09 AC5: a lock clears the copied password', async () => {
      const password = await copyAPassword();
      expect(password).not.toBe('');
      await systemBack();

      await main.lockVault();

      await browser.waitUntil(async () => (await readClipboard()) === '', {
        timeout: 3000, timeoutMsg: 'The password is still on the clipboard after the lock',
      });
      expect(await appInForeground()).toBe(true);
    });

    it('US-03 AC5, US-09 AC5: a lock leaves alone what was copied after FevLock\'s copy', async () => {
      await copyAPassword();
      // Past the 2 s in which a new clip still counts as an echo of FevLock's own copy
      // (docs/technical-decisions.md, spike S2).
      await browser.pause(2500);
      await writeClipboard('autoqa-copied-later');
      await systemBack();

      await main.lockVault();

      await browser.pause(1000);
      expect(await readClipboard()).toBe('autoqa-copied-later');
    });
  });
});
