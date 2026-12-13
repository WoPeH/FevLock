import { relaunchApp, startFresh, startWithVault } from '../support/app.ts';
import { toWebview } from '../support/contexts.ts';
import { create, main, unlock, welcome } from '../support/screens/index.ts';
import { TEST_PASSWORD } from '../support/vault.ts';

describe('US-16 Android layout @android-platform', () => {
  it('US-16 AC1: after unlock the list is home, with search on top and the bottom navigation @smoke', async () => {
    await startWithVault();

    await expect(main.root()).toHaveAttribute('data-layout', 'phone');
    await expect(main.search()).toBeDisplayed();
    await expect(main.navAll()).toBeDisplayed();
    await expect(main.navFavorites()).toBeDisplayed();
    await expect(main.navGroups()).toBeDisplayed();
    await expect(main.navAll()).toHaveAttribute('aria-current', 'page');
    await expect(main.list()).toBeDisplayed();
  });

  it('US-16 AC13: a new vault shows the one-time "stored only on this phone" banner @smoke', async () => {
    await startFresh();
    await toWebview();
    await welcome.createButton().click();
    await create.createVault('Smoke', TEST_PASSWORD);

    await expect(main.storedHereBanner()).toBeDisplayed();
    await expect(main.storedHereBanner()).toHaveText(expect.stringContaining('stored only on this phone'));
    await expect(main.storedHereSaveCopy()).toBeDisplayed();
    await main.storedHereDismiss().click();
    await expect(main.storedHereBanner()).not.toBeExisting();

    // One-time: it stays gone after a restart.
    await relaunchApp();
    await unlock.unlockWith(TEST_PASSWORD);
    await expect(main.storedHereBanner()).not.toBeExisting();
  });
});
