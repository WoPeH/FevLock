import { rememberedVaultPath, startWithVault } from '../support/app.ts';
import { entryList, main, toast } from '../support/screens/index.ts';
import { checkVault, pullAppFile } from '../support/vault.ts';

describe('US-08 Delete an entry @editing', () => {
  let source: string;

  beforeEach(async () => {
    source = await startWithVault();
  });

  it('US-08 AC3, US-16 AC5: after a left swipe, Undo brings the entry back with all its data @smoke', async () => {
    const original = checkVault(source);
    const [title] = await entryList.titles();

    await entryList.swipeToDelete(title);
    await expect(toast.of('undo')).toBeDisplayed();
    expect(await main.countValue()).toBe(19);
    await toast.undo().click();

    await browser.waitUntil(async () => (await main.countValue()) === 20, { timeoutMsg: 'The entry did not come back' });
    expect(await entryList.titles()).toContain(title);
    // Stored side: the saved vault has exactly the original content again.
    await browser.waitUntil(() => {
      const saved = checkVault(pullAppFile(rememberedVaultPath()));
      return saved.ok && original.ok && saved.contentHash === original.contentHash;
    }, { timeout: 5000, timeoutMsg: 'The saved vault does not match the original after Undo' });
  });
});
