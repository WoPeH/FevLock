import { relaunchApp, startFresh, startWithVault } from '../support/app.ts';
import { config } from '../support/config.ts';
import { closeKeyboard, inNative, systemBack, toNative, toWebview, waitForKeyboard } from '../support/contexts.ts';
import { create, details, entryForm, entryList, generator, main, unlock, welcome } from '../support/screens/index.ts';
import { TEST_PASSWORD, vaultEntries } from '../support/vault.ts';

/** 4: in the foreground, 3: running in the background (Appium's app states). */
const appState = () => inNative(() => driver.queryAppState(config.appId));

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

  it('US-16 (Android habits): back with the keyboard open closes the keyboard and keeps the search', async () => {
    await startWithVault();
    // As a person does it: tap the field, wait for the keyboard, then type.
    await main.search().click();
    await waitForKeyboard();
    await main.search().addValue('a');
    await expect(main.title()).toHaveText('Results');

    await systemBack();

    await waitForKeyboard({ open: false });
    await expect(main.search()).toHaveValue('a');
    await expect(main.title()).toHaveText('Results');
  });

  it('US-16 AC3: back closes one layer at a time: generator, edit form, details', async () => {
    const source = await startWithVault();
    await entryList.open(vaultEntries(source)[0].title);
    await details.edit().click();
    await entryForm.generate().click();
    await expect(generator.root()).toBeDisplayed();
    await closeKeyboard();

    await systemBack();
    await expect(generator.root()).not.toBeExisting();
    await expect(entryForm.root()).toBeDisplayed();

    await systemBack();
    await expect(entryForm.root()).not.toBeExisting();
    await expect(details.root()).toBeDisplayed();

    await systemBack();
    await expect(details.root()).not.toBeExisting();
    await expect(main.list()).toBeDisplayed();
    expect(await appState()).toBe(4);
  });

  it('US-16 AC3: back on "Discard changes?" keeps editing, and the next back asks again', async () => {
    const source = await startWithVault();
    await entryList.open(vaultEntries(source)[0].title);
    await details.edit().click();
    await entryForm.title().addValue('x');
    await closeKeyboard();

    await systemBack();
    await expect(entryForm.discardDialog()).toBeDisplayed();
    await systemBack();
    await expect(entryForm.discardDialog()).not.toBeExisting();
    await expect(entryForm.root()).toBeDisplayed();

    await systemBack();
    await expect(entryForm.discardDialog()).toBeDisplayed();
    await entryForm.discardConfirm().click();
    await expect(details.root()).toBeDisplayed();
  });

  it('US-16 AC15: back on the list puts the app in the background without locking', async () => {
    await startWithVault();
    await expect(main.list()).toBeDisplayed();

    // The WebView context is gone while the app is in the background: stay native until it's back.
    await toNative();
    await driver.pressKeyCode(4);

    await browser.waitUntil(async () => (await driver.queryAppState(config.appId)) === 3, {
      timeoutMsg: 'The app did not go to the background',
    });
    await driver.execute('mobile: activateApp', { appId: config.appId });
    await toWebview();
    await expect(main.list()).toBeDisplayed();
    await expect(unlock.root()).not.toBeExisting();
  });

  it('US-16 AC7: the keyboard makes the edit form scroll, not shrink: every field keeps its size', async () => {
    const source = await startWithVault();
    await entryList.open(vaultEntries(source).find((e) => e.notes)!.title);
    const fullHeight = await browser.execute(() => window.innerHeight);
    await details.edit().click();
    await closeKeyboard();
    const measure = () => browser.execute(() => ({
      viewport: window.innerHeight,
      fields: ['form-title', 'form-username', 'form-password', 'form-url', 'form-notes', 'form-group'].map((id) => {
        const el = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
        // The password input sits in a box with the eye and Generate: measure the box.
        const box = (el.closest('.control') ?? el).getBoundingClientRect();
        return `${id} ${Math.round(box.width)}×${Math.round(box.height)}`;
      }),
    }));
    // The page grows back after the keyboard has gone (later on API 28): wait for it.
    await browser.waitUntil(async () => (await measure()).viewport === fullHeight, {
      timeoutMsg: 'The page did not grow back after the keyboard closed',
    });
    const closed = await measure();

    await entryForm.title().click();
    await waitForKeyboard();
    // The keyboard is up before the page is resized: wait for the smaller page.
    await browser.waitUntil(async () => (await measure()).viewport < closed.viewport - 100, {
      timeoutMsg: 'The page did not get smaller for the keyboard',
    });
    await browser.pause(300);

    expect((await measure()).fields).toEqual(closed.fields);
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
