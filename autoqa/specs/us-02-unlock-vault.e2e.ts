import { readFileSync } from 'node:fs';
import {
  clearDownloads, launchApp, pushToDownloads, readAppConfig, rememberedVaultPath, seedVault, startFresh, startWithVault,
} from '../support/app.ts';
import { toWebview } from '../support/contexts.ts';
import { badVaults, makeBadVault, type BadVaultKind } from '../support/fixtures.ts';
import { pickFromDownloads } from '../support/picker.ts';
import { main, unlock, welcome } from '../support/screens/index.ts';
import { checkVault, deviceSha256, pullAppFile, TEST_PASSWORD, testVault, vaultIdOf } from '../support/vault.ts';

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

  it('US-02 AC10: while the key is derived, progress is shown and the page keeps drawing', async () => {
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
});
