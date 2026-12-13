import { relaunchApp, rememberedVaultPath, appDir, startFresh } from '../support/app.ts';
import { toWebview } from '../support/contexts.ts';
import { create, main, unlock, welcome } from '../support/screens/index.ts';
import { byTestId } from '../support/selectors.ts';
import { checkVault, pullAppFile, TEST_PASSWORD } from '../support/vault.ts';

describe('US-01 Create a new vault @access', () => {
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

  it('US-01 AC8: after a restart, the created vault is remembered @smoke', async () => {
    await welcome.createButton().click();
    await create.createVault('Smoke', TEST_PASSWORD);

    await relaunchApp();

    await expect(unlock.root()).toBeDisplayed();
    await expect(unlock.vaultName()).toHaveText('Smoke');
  });
});
