import { rememberedVaultPath, startWithVault } from '../support/app.ts';
import { inNative, systemBack, waitForKeyboard } from '../support/contexts.ts';
import { tapAt, tapPoint } from '../support/gestures.ts';
import { details, entryList, main, unlock } from '../support/screens/index.ts';
import { pullAppFile, TEST_PASSWORD, vaultEntries, type VaultEntry } from '../support/vault.ts';

describe('US-13 Mark favorites @browse', () => {
  let entries: VaultEntry[];

  beforeEach(async () => {
    entries = vaultEntries(await startWithVault());
  });

  const idsOf = (list: { id: string }[]) => list.map((e) => e.id).sort();

  /** The first row on screen whose entry is (or is not) a favorite. */
  async function firstShown(favorite: boolean): Promise<VaultEntry> {
    for (const title of await entryList.titles()) {
      const entry = entries.find((e) => e.title === title);
      if (entry?.favorite === favorite) return entry;
    }
    throw new Error(`No ${favorite ? 'favorite' : 'other'} entry on screen`);
  }

  /** Waits until the saved vault file has this flag for the entry. */
  async function expectSaved(id: string, favorite: boolean): Promise<void> {
    await browser.waitUntil(
      () => vaultEntries(pullAppFile(rememberedVaultPath())).find((e) => e.id === id)?.favorite === favorite,
      { timeout: 5000, timeoutMsg: `The saved vault does not have favorite = ${favorite}` },
    );
  }

  it('US-13 AC1: the heart in a row and on the details screen turns favorite on and off', async () => {
    const entry = await firstShown(false);
    const heart = await entryList.heart(entry.title);
    await expect(heart).toHaveAttribute('aria-pressed', 'false');

    await heart.click();

    await expect(heart).toHaveAttribute('data-favorite', 'true');
    await expect(heart).toHaveAttribute('aria-pressed', 'true');
    // Only the heart: the row does not open.
    expect(await details.root().isExisting()).toBe(false);
    await expectSaved(entry.id, true);

    await entryList.open(entry.title);
    await expect(details.favorite()).toHaveAttribute('data-favorite', 'true');
    await details.favorite().click();
    await expect(details.favorite()).toHaveAttribute('data-favorite', 'false');
    await expectSaved(entry.id, false);
    await details.back().click();
    await expect(await entryList.heart(entry.title)).toHaveAttribute('data-favorite', 'false');
  });

  it('US-13 AC3: the Favorites tab lists only the favorites', async () => {
    const favorites = idsOf(entries.filter((e) => e.favorite));
    expect(favorites.length).toBeGreaterThan(0);

    await main.navFavorites().click();

    await expect(main.title()).toHaveText('Favorites');
    expect(idsOf(await entryList.allRows())).toEqual(favorites);
    expect(await main.countValue()).toBe(favorites.length);
  });

  it('US-13 AC4: a favorite is saved at once and is still a favorite after lock and unlock', async () => {
    const entry = await firstShown(false);

    await (await entryList.heart(entry.title)).click();
    await expectSaved(entry.id, true);
    await main.lockVault();
    await unlock.unlockWith(TEST_PASSWORD);

    await expect(await entryList.heart(entry.title)).toHaveAttribute('data-favorite', 'true');
  });

  it('US-13 AC5: an entry removed from favorites leaves the Favorites list', async () => {
    const count = entries.filter((e) => e.favorite).length;
    await main.navFavorites().click();
    await expect(main.title()).toHaveText('Favorites');
    const entry = await firstShown(true);

    await (await entryList.heart(entry.title)).click();

    await browser.waitUntil(async () => !(await entryList.titles()).includes(entry.title), {
      timeoutMsg: 'The row stayed in Favorites',
    });
    expect(await main.countValue()).toBe(count - 1);
    await expectSaved(entry.id, false);
  });

  // Defect D-01 (docs/testing/defects.md): the heart kept the search field focused after back
  // had closed the keyboard, and Android's WebView opens the keyboard after a tap while a
  // text field has focus. A native tap, as a finger does it.
  it('US-13 AC1 (D-01): after a search and back, tapping a row\'s heart keeps the keyboard closed', async () => {
    await main.search().click();
    await waitForKeyboard();
    await systemBack();
    await waitForKeyboard({ open: false });
    const height = await browser.execute(() => window.innerHeight);
    const entry = await firstShown(false);
    const heart = await entryList.heart(entry.title);

    await tapAt(await tapPoint(heart));

    await expect(heart).toHaveAttribute('data-favorite', 'true');
    // The keyboard opened after the favorite changed, and stayed open: a fixed wait, then
    // a look, is enough (there is no event to wait for when nothing should happen).
    await browser.pause(1500);
    expect(await inNative(() => driver.isKeyboardShown())).toBe(false);
    expect(await browser.execute(() => window.innerHeight)).toBe(height);
    await expectSaved(entry.id, true);
  });
});
