import { appDir, launchApp, relaunchApp, rememberedVaultPath, seedVault, startFresh } from '../support/app.ts';
import { toWebview } from '../support/contexts.ts';
import { create, main, unlock, welcome } from '../support/screens/index.ts';
import { byTestId } from '../support/selectors.ts';
import { checkVault, deviceSha256, pullAppFile, sha256File, TEST_PASSWORD, testVault } from '../support/vault.ts';

describe('US-01 Create a new vault @access', () => {
  describe('from the first start', () => {
    beforeEach(async () => {
      await startFresh();
      await toWebview();
    });

    it('US-01 AC1: first start shows the welcome screen @smoke', async () => {
      await expect(welcome.root()).toBeDisplayed();
      await expect(welcome.createButton()).toHaveText('Create new vault');
      await expect(welcome.openButton()).toHaveText('Open existing vault');
    });

    it('US-01 AC2, US-16 AC10: a new vault opens empty and is stored in app storage @smoke', async () => {
      await welcome.createButton().click();
      await expect(create.root()).toBeDisplayed();
      // Android has no "choose location" step.
      await expect(byTestId('create-choose-location')).not.toBeExisting();

      await create.createVault('Smoke', TEST_PASSWORD);

      await expect(main.empty()).toBeDisplayed();
      expect(await main.countValue()).toBe(0);
      const path = rememberedVaultPath();
      expect(path).toBe(`${appDir()}/vaults/Smoke.fevlock`);
      expect(checkVault(pullAppFile(path))).toMatchObject({ ok: true, name: 'Smoke', entries: 0 });
    });

    it('US-01 AC5: the strength meter follows the typing: Weak, Fair, Strong', async () => {
      await welcome.createButton().click();
      await expect(create.strength()).toHaveAttribute('data-strength', 'none');

      // Scores of the Rust scorer (zxcvbn): Tulip7 = Weak, Tulip7Or = Fair, Tulip7Orbit = Strong.
      await create.password().setValue('Tulip7');
      await expect(create.strength()).toHaveAttribute('data-strength', 'Weak');
      await create.password().addValue('Or');
      await expect(create.strength()).toHaveAttribute('data-strength', 'Fair');
      await create.password().addValue('bit');
      await expect(create.strength()).toHaveAttribute('data-strength', 'Strong');
      await expect(create.strength()).toHaveText('Strong');
    });

    it('US-01 AC6: a weak password shows a warning, and Create still makes the vault', async () => {
      await welcome.createButton().click();
      await create.fill('Weak one', 'password1');

      await expect(create.strength()).toHaveAttribute('data-strength', 'Weak');
      await expect(create.weakWarning()).toBeDisplayed();
      await expect(create.submit()).toBeEnabled();

      await create.submit().click();
      await main.root().waitForDisplayed({ timeout: 60_000 });
      expect(checkVault(pullAppFile(rememberedVaultPath()), 'password1')).toMatchObject({ ok: true, name: 'Weak one' });
    });

    it('US-01 AC8: after a restart, the created vault is remembered @smoke', async () => {
      await welcome.createButton().click();
      await create.createVault('Smoke', TEST_PASSWORD);

      await relaunchApp();

      await expect(unlock.root()).toBeDisplayed();
      await expect(unlock.vaultName()).toHaveText('Smoke');
    });
  });

  it('US-01 AC7: on Android a name in use gets " (2)", and the older vault file is not touched', async () => {
    const older = testVault(20);
    await startFresh({ launch: false });
    seedVault(older, 'Smoke');
    await launchApp();
    await toWebview();

    await unlock.createNew().click();
    await create.createVault('Smoke', TEST_PASSWORD);

    expect(rememberedVaultPath()).toBe(`${appDir()}/vaults/Smoke (2).fevlock`);
    expect(checkVault(pullAppFile(rememberedVaultPath()))).toMatchObject({ ok: true, name: 'Smoke', entries: 0 });
    expect(deviceSha256('vaults/Smoke.fevlock', true)).toBe(sha256File(older));
  });
});
