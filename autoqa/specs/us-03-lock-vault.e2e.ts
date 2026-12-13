import { startWithVault } from '../support/app.ts';
import { main, unlock } from '../support/screens/index.ts';

describe('US-03 Lock the vault @access', () => {
  beforeEach(async () => {
    await startWithVault();
  });

  it('US-03 AC1, US-16 AC8: Lock in the top app bar shows the unlock screen @smoke', async () => {
    await expect(main.lock()).toBeDisplayed();

    await main.lock().click();

    await expect(unlock.root()).toBeDisplayed();
    await expect(unlock.vaultName()).toHaveText('Test vault (20)');
    await expect(main.root()).not.toBeExisting();
  });
});
