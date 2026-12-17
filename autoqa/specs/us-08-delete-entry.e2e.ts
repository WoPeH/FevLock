import { rememberedVaultPath, startWithVault } from '../support/app.ts';
import { tapAt, tapPoint, webViewBounds } from '../support/gestures.ts';
import { contextMenu, details, entryList, main, toast, unlock } from '../support/screens/index.ts';
import { checkVault, pullAppFile, TEST_PASSWORD } from '../support/vault.ts';

describe('US-08 Delete an entry @editing', () => {
  let source: string;

  beforeEach(async () => {
    source = await startWithVault();
  });

  it('US-08 AC3, US-16 AC5: after a left swipe, Undo brings the entry back with all its data @smoke @timing', async () => {
    const original = checkVault(source);
    const [title] = await entryList.titles();
    // Undo lasts 5 s, so nothing comes between the swipe and the tap, as for a person: the page
    // records the list count, and the checks follow the tap. The tap is native, aimed with the
    // WebView's place taken before the swipe: on a CI runner a WebDriver click on Undo took 3.9 s
    // and the toast was gone before it landed.
    await main.recordCounts();
    const origin = await webViewBounds();

    await entryList.swipeToDelete(title);
    await tapAt(await tapPoint(await toast.undo(), origin));

    await browser.waitUntil(async () => (await main.countValue()) === 20, { timeoutMsg: 'The entry did not come back' });
    expect(await main.recordedCounts()).toEqual([20, 19, 20]);
    expect(await entryList.titles()).toContain(title);
    // Stored side: the saved vault has exactly the original content again.
    await browser.waitUntil(() => {
      const saved = checkVault(pullAppFile(rememberedVaultPath()));
      return saved.ok && original.ok && saved.contentHash === original.contentHash;
    }, { timeout: 5000, timeoutMsg: 'The saved vault does not match the original after Undo' });
  });

  /** The saved vault's titles. */
  const savedTitles = () => {
    const saved = checkVault(pullAppFile(rememberedVaultPath()));
    if (!saved.ok) throw new Error(saved.message);
    return saved.titles;
  };

  it('US-08 AC1, AC2: Delete in the details removes the entry at once, saves the vault and offers Undo @timing', async () => {
    const [title] = await entryList.titles();
    await entryList.open(title);

    await details.delete().click();

    await expect(details.root()).not.toBeExisting();
    await expect(toast.message('undo')).toHaveText('Entry deleted');
    await expect(toast.undo()).toBeDisplayed();
    expect(await main.countValue()).toBe(19);
    expect(await entryList.titles()).not.toContain(title);
    const saved = savedTitles();
    expect(saved).toHaveLength(19);
    expect(saved).not.toContain(title);
  });

  it('US-08 AC1: Delete in a row\'s long-press menu removes the entry', async () => {
    const [, title] = await entryList.titles();
    await entryList.openMenu(title);
    await expect(contextMenu.title()).toHaveText(title);

    await contextMenu.delete().click();

    await expect(toast.of('undo')).toBeDisplayed();
    expect(await main.countValue()).toBe(19);
    expect(await entryList.titles()).not.toContain(title);
  });

  // The 5 s are timed with the page's clock from the toast appearing (toast.watch): timing from
  // when the test sees it would add the WebDriver round trips to every wait.

  it('US-08 AC4: Undo still works 4 s after the delete @timing', async () => {
    const [title] = await entryList.titles();
    // Everything that can be done before the 5 s start is done before them: where the WebView
    // is on screen, and a record of when the tap really lands (to check the test's own timing).
    const origin = await webViewBounds();
    await browser.execute(() => document.addEventListener('click', (e) => {
      if ((e.target as Element).closest('[data-testid="toast-undo"]')) (window as unknown as { undoAt: number }).undoAt = performance.now();
    }, { capture: true }));
    await toast.watch('undo');
    await entryList.swipeToDelete(title);
    await expect(toast.undo()).toBeDisplayed();
    // A native tap, aimed before the wait: a WebDriver click on the toast can take over a
    // second to land, which would push "4 s" past the 5 s.
    const undo = await tapPoint(await toast.undo(), origin);
    await toast.waitUntilAge(3800);

    await tapAt(undo);

    await browser.waitUntil(async () => (await main.countValue()) === 20, { timeoutMsg: 'The entry did not come back' });
    expect(await entryList.titles()).toContain(title);
    const tappedAt = await browser.execute(() => {
      const w = window as unknown as { undoAt: number; toastShownAt: number };
      return w.undoAt - w.toastShownAt;
    });
    expect(tappedAt).toBeGreaterThan(3500);
    expect(tappedAt).toBeLessThan(5000);
  });

  it('US-08 AC4: the Undo toast is there at 4 s and gone at 6 s; the deletion stays @timing', async () => {
    const [title] = await entryList.titles();
    await toast.watch('undo');
    await entryList.swipeToDelete(title);
    await expect(toast.undo()).toBeDisplayed();

    await toast.waitUntilAge(4000);
    expect(await toast.of('undo').isExisting()).toBe(true);
    await toast.waitUntilAge(6000);
    expect(await toast.of('undo').isExisting()).toBe(false);

    expect(await main.countValue()).toBe(19);
    expect(savedTitles()).not.toContain(title);
  });

  it('US-08 AC4: a lock makes the deletion final', async () => {
    const [title] = await entryList.titles();
    await entryList.swipeToDelete(title);
    await expect(toast.undo()).toBeDisplayed();

    await main.lockVault();
    await unlock.unlockWith(TEST_PASSWORD);

    expect(await toast.of('undo').isExisting()).toBe(false);
    expect(await main.countValue()).toBe(19);
    expect(await entryList.titles()).not.toContain(title);
    expect(savedTitles()).not.toContain(title);
  });
});
