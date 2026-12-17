import { readFileSync } from 'node:fs';
import { adb } from '../support/adb.ts';
import {
  clearDownloads, DOWNLOADS, downloadsVaults, persistedPermission, pullFromDownloads, readAppConfig, relaunchApp,
  rememberedVaultPath, startFresh, startWithPickedVault, startWithVault,
} from '../support/app.ts';
import { copiedBy } from '../support/clipboard.ts';
import { config } from '../support/config.ts';
import { closeKeyboard, inNative, systemBack, toNative, toWebview, waitForKeyboard } from '../support/contexts.ts';
import { cutoutTop, mainColour, setRemoveAnimations, simulateCutout, systemBars } from '../support/display.ts';
import { isOnScreen, swipe, tap, webViewBounds } from '../support/gestures.ts';
import { scrollToEnd, scrollToStart, touchTargets, widerThanScreen } from '../support/layout.ts';
import { cancelPicker, saveToDownloads } from '../support/picker.ts';
import {
  contextMenu, create, details, entryForm, entryList, generator, groups, main, toast, unlock, welcome,
} from '../support/screens/index.ts';
import {
  checkVault, deviceSha256, pullAppFile, TEST_PASSWORD, vaultEntries, vaultIdOf, type VaultReport,
} from '../support/vault.ts';

/** 4: in the foreground, 3: running in the background (Appium's app states). */
const appState = () => inNative(() => driver.queryAppState(config.appId));

/** The form puts the cursor in the title as it opens, and the keyboard comes up a moment later:
 *  wait for it, then close it. A back press sent before it is up would close the form's layer. */
async function formKeyboardClosed(): Promise<void> {
  await waitForKeyboard();
  await closeKeyboard();
}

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
  it('US-16 AC5: a right swipe copies the password of the row; the entry stays', async () => {
    const source = await startWithVault();
    const entry = vaultEntries(source).find((e) => e.hasPassword)!;
    await entryList.open(entry.title);
    const password = await details.revealPassword();
    await systemBack();
    const before = checkVault(pullAppFile(rememberedVaultPath()));

    expect(await copiedBy(() => entryList.swipeToCopy(entry.title))).toBe(password);

    await expect(toast.message('copy')).toHaveText('Password copied — clears in 30s');
    await expect(await entryList.row(entry.title)).toBeDisplayed();
    expect(checkVault(pullAppFile(rememberedVaultPath()))).toEqual(before);
  });

  it('US-16 AC6: a long-press on a row opens Copy username, Copy password, Edit and Delete', async () => {
    const source = await startWithVault();
    const entry = vaultEntries(source).find((e) => e.username && e.hasPassword)!;
    await entryList.open(entry.title);
    const password = await details.revealPassword();
    await systemBack();
    const items = ['Copy username', 'Copy password', 'Edit', 'Delete'];

    await entryList.openMenu(entry.title);
    const labels = await browser.execute(() =>
      [...document.querySelectorAll('[data-testid="context-menu"] [role="menuitem"]')].map((i) => (i as HTMLElement).innerText.trim()));
    // In this order; the menu also has the US-13 favorite item.
    expect(labels.filter((l) => items.includes(l))).toEqual(items);

    expect(await copiedBy(() => contextMenu.copyUsername().click())).toBe(entry.username);
    await entryList.openMenu(entry.title);
    expect(await copiedBy(() => contextMenu.copyPassword().click())).toBe(password);
    await entryList.openMenu(entry.title);
    await contextMenu.edit().click();
    await expect(entryForm.root()).toBeDisplayed();
    await expect(entryForm.title()).toHaveValue(entry.title);
    // Delete: US-08 AC1 (`us-08-delete-entry.e2e.ts`).
  });

  /** Whether a tap at the centre of each element lands on it. Elements whose centre is off
   *  screen (scrolled out) are left out. */
  const onTop = (selector: string) => browser.execute((sel: string) => [...document.querySelectorAll(sel)].flatMap((el) => {
    const r = el.getBoundingClientRect();
    const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return [];
    const hit = document.elementFromPoint(x, y);
    return [!!hit && (hit === el || el.contains(hit))];
  }), selector);

  it('D-03: a toast never covers a bottom sheet; it steps back while the sheet is open @timing', async () => {
    const source = await startWithVault();
    const entry = vaultEntries(source).find((e) => e.username)!;
    await entryList.openMenu(entry.title);
    await contextMenu.copyUsername().click();
    // The copy toast stays 30 s.
    await expect(toast.of('copy')).toBeDisplayed();

    await entryList.openMenu(entry.title);
    await expect(toast.of('copy')).not.toBeDisplayed();
    expect(await onTop('[data-testid="context-menu"] [role="menuitem"]')).toEqual([true, true, true, true, true]);
    await systemBack();
    await expect(toast.of('copy')).toBeDisplayed();

    await entryList.open(entry.title);
    await details.edit().click();
    await formKeyboardClosed();
    await entryForm.generate().click();
    await expect(generator.root()).toBeDisplayed();
    await expect(toast.of('copy')).not.toBeDisplayed();
    expect(await onTop('[data-testid="generator"] button, [data-testid="generator"] label')).not.toContain(false);
  });

  // Details that fit on the screen can't be scrolled out from under a toast; long details pass
  // under it while scrolling, as under any overlay, but at their end every button is free.
  it('D-05: the copy toast leaves the details\' buttons free at their top and end, on a 360 × 728 dp window too', async () => {
    const source = await startWithVault();
    const entry = vaultEntries(source).find((e) => e.username && e.hasPassword)!;
    await entryList.open(entry.title);
    const password = await details.revealPassword();
    // The order a person uses: username first, then the password.
    await details.copyUsernameLarge().click();
    await expect(toast.of('copy')).toBeDisplayed();

    const buttons = '[data-testid="entry-detail"] button, [data-testid="entry-detail"] a[href]';
    await scrollToStart();
    expect(await onTop(buttons)).not.toContain(false);
    await scrollToEnd();
    expect(await onTop(buttons)).not.toContain(false);
    expect(await copiedBy(() => details.copyPasswordLarge().click())).toBe(password);
  });

  it('D-06: with the keyboard open, a finger scrolls the form to Save and taps it: the entry is saved', async () => {
    const source = await startWithVault();
    const entry = vaultEntries(source)[0];
    await entryList.open(entry.title);
    await details.edit().click();
    await entryForm.title().setValue(`${entry.title} renamed`);
    await waitForKeyboard();
    // On a 360 × 728 dp window the keyboard leaves Save below the fold. How far a swipe scrolls
    // varies: on a CI runner one stopped about 150 px short of Save. A person swipes again, and
    // so does the test, up to three swipes.
    const save = await entryForm.save();
    let swipes = 0;
    do {
      await swipe(await entryForm.root(), 'up');
    } while (!(await isOnScreen(save)) && ++swipes < 3);
    await tap(save);

    await expect(details.title()).toHaveText(`${entry.title} renamed`);
  });

  describe('touch targets and width (US-16 AC7, US-13 AC6)', () => {
    let small: string[];
    let wide: string[];
    let measured: Record<string, string[]>;

    beforeEach(() => {
      small = [];
      wide = [];
      measured = {};
    });

    /** Measures the controls on screen now; collects those under 48 × 48 dp and anything
     *  wider than the screen. Every screen must have controls to measure. */
    async function check(screen: string): Promise<void> {
      const targets = await touchTargets();
      expect(targets.length).toBeGreaterThan(0);
      measured[screen] = targets.map((t) => t.name);
      for (const t of targets) {
        if (t.width < 48 || t.height < 48) small.push(`${screen}: ${t.name} ${t.width}×${t.height} dp (${t.stops})`);
      }
      wide.push(...(await widerThanScreen()).map((w) => `${screen}: ${w}`));
    }

    afterEach(function () {
      // The measured controls, for the report when a test fails.
      if (this.currentTest?.state === 'failed') console.log(`Measured: ${JSON.stringify(measured, null, 1)}`);
    });

    it('US-16 AC7: before unlock, touch targets are at least 48 × 48 dp and nothing is wider than 360 dp', async () => {
      await startFresh();
      await toWebview();
      expect(await browser.execute(() => window.innerWidth)).toBe(360);
      await check('welcome');
      await welcome.createButton().click();
      await closeKeyboard();
      await check('create');
      await startWithVault();
      await main.lockVault();
      await closeKeyboard();
      await check('unlock');

      expect(small).toEqual([]);
      expect(wide).toEqual([]);
    });

    it('US-16 AC7, US-13 AC6: with the vault open, touch targets are at least 48 × 48 dp and nothing is wider than 360 dp', async () => {
      const source = await startWithVault();
      const [entry] = vaultEntries(source);
      await check('list');
      // US-13 AC6: the hearts were measured.
      expect(measured.list).toContain('button "entry-favorite"');
      await main.more().click();
      await check('⋮ menu');
      await systemBack();
      await entryList.openMenu(entry.title);
      await check('row menu');
      await systemBack();

      await entryList.open(entry.title);
      await check('details');
      expect(measured.details).toContain('button "detail-favorite"');
      await scrollToEnd();
      await check('details, end');
      await details.edit().click();
      await formKeyboardClosed();
      await check('edit form');
      await scrollToEnd();
      await check('edit form, end');
      await entryForm.generate().click();
      await expect(generator.root()).toBeDisplayed();
      await check('generator');
      await systemBack();
      await entryForm.title().addValue('x');
      await closeKeyboard();
      await systemBack();
      await expect(entryForm.discardDialog()).toBeDisplayed();
      await check('discard dialog');
      await entryForm.discardConfirm().click();
      await systemBack();

      await groups.open();
      await check('groups');
      await groups.openMenu('Work');
      await check('group menu');
      await contextMenu.deleteGroup().click();
      await expect(groups.deleteDialog()).toBeDisplayed();
      await check('delete group dialog');
      await groups.deleteCancel().click();

      await main.navAll().click();
      await entryList.swipeToDelete(entry.title);
      await expect(toast.undo()).toBeDisplayed();
      await check('undo toast');

      expect(small).toEqual([]);
      expect(wide).toEqual([]);
    });
  });

  it('US-16 AC7: the app runs edge to edge behind the system bars; its content stays clear of them', async () => {
    await startWithVault();
    const background = await browser.execute(() => getComputedStyle(document.body).backgroundColor);
    const bars = await systemBars();
    const web = await webViewBounds();

    // The test AVDs have a navigation bar, as phones do. The content fills the space between
    // the bars: clear of them, with no gap.
    expect(bars.navigation).not.toBeNull();
    expect(web.y).toBe(bars.status.bottom);
    expect(web.y + web.height).toBe(bars.navigation!.top);
    // Behind the bars, the app's background (the bars' icons aside).
    expect(mainColour(bars.status)).toBe(background);
    expect(mainColour(bars.navigation!)).toBe(background);
  });

  it('US-16 AC7: with a display cutout, the content starts below it', async () => {
    try {
      // Developer options › "Simulate a display with a cutout" › Tall cutout.
      await simulateCutout('tall');
      await startWithVault();
      const cutout = cutoutTop();
      const bars = await systemBars();
      const web = await webViewBounds();

      expect(cutout).toBeGreaterThan(0);
      expect(web.y).toBe(Math.max(cutout, bars.status.bottom));
      await expect(main.lock()).toBeDisplayed();
    } finally {
      await simulateCutout(null);
    }
  });

  it('US-16 AC16, US-15 AC4: with "Remove animations" on, FevLock uses reduced motion after a restart', async () => {
    /** Records each script animation the page starts (the heart's pop is one, US-13 AC 2). */
    const recordAnimations = () => browser.execute(() => {
      const w = window as unknown as { autoqaAnimated: string[] };
      w.autoqaAnimated = [];
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
        w.autoqaAnimated.push(this.closest('[data-testid]')?.getAttribute('data-testid') ?? this.tagName);
        return animate.apply(this, args);
      };
    });
    const state = async (heartOf: string) => {
      await recordAnimations();
      await (await entryList.heart(heartOf)).click();
      await expect(await entryList.heart(heartOf)).toHaveAttribute('data-favorite', 'true');
      return browser.execute(() => ({
        reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
        animated: (window as unknown as { autoqaAnimated: string[] }).autoqaAnimated,
        fabTransition: getComputedStyle(document.querySelector('[data-testid="fab-new-entry"]')!).transitionDuration,
      }));
    };
    try {
      // Control: with animations, the heart pops and the + button has a transition.
      const source = await startWithVault();
      const notFavorite = vaultEntries(source).filter((e) => !e.favorite).map((e) => e.title);
      const [first, second] = await entryList.titles().then((t) => t.filter((title) => notFavorite.includes(title)));
      const moving = await state(first);
      expect(moving.reduced).toBe(false);
      expect(moving.animated).toContain('entry-favorite');
      expect(moving.fabTransition).not.toBe('0s');

      setRemoveAnimations(true);
      await startWithVault();
      const reduced = await state(second);
      expect(reduced.reduced).toBe(true);
      expect(reduced.animated).toEqual([]);
      expect(reduced.fabTransition).toBe('0s');
    } finally {
      setRemoveAnimations(false);
    }
  });

  describe('vault files through the system picker (US-16 AC11–13)', () => {
    /** A vault that opened; anything else fails the test with check_vault's reason. */
    const opened = (report: VaultReport) => {
      if (!report.ok) throw new Error(`The vault does not open: ${report.message}`);
      return report;
    };
    const sizeOf = (path: string) => Number(adb.shell(`stat -c %s '${path}'`).trim());

    /** Opens `Picked.fevlock` (20 entries) from Downloads on the welcome screen and unlocks it.
     *  Returns the host path of the vault file. */
    async function openPicked(): Promise<string> {
      const source = await startWithPickedVault({ unlocked: false });
      // Until the first unlock the app knows only the file's name.
      await expect(unlock.vaultName()).toHaveText('Picked');
      await unlock.unlockWith(TEST_PASSWORD);
      return source;
    }

    beforeEach(() => clearDownloads());
    after(() => clearDownloads());

    it('US-16 AC11: Open existing vault takes the file from the system picker and keeps a lasting read/write permission', async () => {
      const source = await openPicked();

      expect(await main.countValue()).toBe(20);
      const remembered = readAppConfig()?.vault as { path: string; vaultId: string; fileName?: string };
      expect(remembered.path).toMatch(/^content:\/\//);
      expect(remembered.fileName).toBe('Picked.fevlock');
      expect(remembered.vaultId).toBe(vaultIdOf(readFileSync(source)));
      // 3: read and write, kept by Android for the app (it survives a phone restart: checked by hand).
      expect(persistedPermission(remembered.path)).toBe(3);
      // FevLock works on the picked file itself: nothing is copied into app storage.
      expect(adb.runAs(config.appId, 'ls vaults 2>/dev/null || true').trim()).toBe('');
    });

    it('US-16 AC11: a change is saved into the picked file, and the file is cut to its new, smaller length', async () => {
      const source = await openPicked();
      const picked = `${DOWNLOADS}/Picked.fevlock`;
      const sizeBefore = sizeOf(picked);
      const [title] = await entryList.titles();

      await entryList.openMenu(title);
      await contextMenu.delete().click();
      await expect(toast.of('undo')).toBeDisplayed();

      const saved = opened(checkVault(pullFromDownloads('Picked.fevlock')));
      expect(saved.vaultId).toBe(vaultIdOf(readFileSync(source)));
      expect(saved.entries).toBe(19);
      expect(saved.titles).not.toContain(title);
      // A provider that ignores "truncate" leaves the old end of the file in place (TD-02 B).
      expect(sizeOf(picked)).toBeLessThan(sizeBefore);
    });

    it('US-16 AC12: Save a copy… writes the vault to a new file with a new vault id; FevLock stays on its own vault @timing', async () => {
      await startWithVault();
      const own = rememberedVaultPath();

      await main.more().click();
      await main.saveCopy().click();
      await saveToDownloads('Backup.fevlock');

      await expect(toast.message('info')).toHaveText('Copy saved');
      const vault = opened(checkVault(pullAppFile(own)));
      const copy = opened(checkVault(pullFromDownloads('Backup.fevlock')));
      expect(copy.vaultId).not.toBe(vault.vaultId);
      // Same name, groups and entries (every field, passwords too: contentHash).
      expect({ ...copy, vaultId: '' }).toEqual({ ...vault, vaultId: '' });
      expect(rememberedVaultPath()).toBe(own);

      // Later changes go to the vault, not to the copy.
      const copyHash = deviceSha256(`${DOWNLOADS}/Backup.fevlock`);
      const [title] = await entryList.titles();
      await entryList.openMenu(title);
      await contextMenu.delete().click();
      await expect(toast.of('undo')).toBeDisplayed();
      expect(opened(checkVault(pullAppFile(own))).entries).toBe(vault.entries - 1);
      expect(deviceSha256(`${DOWNLOADS}/Backup.fevlock`)).toBe(copyHash);
    });

    it('US-16 AC12: leaving the picker without saving makes no copy', async () => {
      await startWithVault();

      await main.more().click();
      await main.saveCopy().click();
      await cancelPicker();

      await expect(main.list()).toBeDisplayed();
      // A toast would follow straight after the picker closes: give it a moment to appear.
      await browser.pause(1000);
      await expect(toast.of('info')).not.toBeExisting();
      await expect(toast.of('error')).not.toBeExisting();
      expect(downloadsVaults()).toEqual([]);
    });

    it('US-16 AC13: Save a copy in the "stored only on this phone" banner saves a copy, and the banner goes @timing', async () => {
      await startFresh();
      await toWebview();
      await welcome.createButton().click();
      await create.createVault('Phone vault', TEST_PASSWORD);

      await main.storedHereSaveCopy().click();
      await saveToDownloads('Phone backup.fevlock');

      await expect(toast.message('info')).toHaveText('Copy saved');
      await expect(main.storedHereBanner()).not.toBeExisting();
      const copy = opened(checkVault(pullFromDownloads('Phone backup.fevlock')));
      expect(copy.name).toBe('Phone vault');
      expect(copy.entries).toBe(0);
      expect(copy.vaultId).not.toBe((readAppConfig()?.vault as { vaultId: string }).vaultId);
    });
  });
});
