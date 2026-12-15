import { adb } from '../support/adb.ts';
import { appInForeground, returnToApp, startWithVault } from '../support/app.ts';
import { config } from '../support/config.ts';
import { systemBack } from '../support/contexts.ts';
import { details, DOTS, entryForm, entryList, main, unlock } from '../support/screens/index.ts';
import { fullTime } from '../support/times.ts';
import { TEST_PASSWORD, vaultEntries } from '../support/vault.ts';

describe('US-06 View entry details @details', () => {
  it('US-06 AC1, US-16 AC3: a tap opens the details; system back returns at the same scroll position @smoke', async () => {
    await startWithVault({ count: 100 });
    // Arrange: scroll the list down (setup, not the behaviour under test).
    const list = await main.list();
    await browser.execute((el: HTMLElement) => { el.scrollTop = 1500; }, list as unknown as HTMLElement);
    await browser.waitUntil(async () => (await browser.execute((el: HTMLElement) => el.scrollTop, list as unknown as HTMLElement)) === 1500);
    // A row in the middle of the visible part of the list. The list renders the rows near the
    // view after the scroll event, so wait until one is there.
    const rowInMiddle = () => browser.execute((el: HTMLElement) => {
      const box = el.getBoundingClientRect();
      const mid = box.top + box.height / 2;
      const row = [...el.querySelectorAll('[data-testid="entry-row"]')].find((r) => {
        const b = r.getBoundingClientRect();
        return b.top <= mid && b.bottom >= mid;
      });
      return row?.querySelector('[data-testid="entry-title"]')?.textContent ?? '';
    }, list as unknown as HTMLElement);
    let title = '';
    await browser.waitUntil(async () => (title = await rowInMiddle()) !== '', { timeoutMsg: 'No row rendered in the middle of the list' });

    await entryList.open(title);
    await expect(details.title()).toHaveText(title);
    await systemBack();

    await expect(details.root()).not.toBeDisplayed();
    await expect(main.list()).toBeDisplayed();
    expect(await browser.execute((el: HTMLElement) => el.scrollTop, list as unknown as HTMLElement)).toBe(1500);
  });

  it('US-06 AC2, AC6: the details show every field, with Copy, Edit and Delete', async () => {
    const source = await startWithVault();
    const full = vaultEntries(source).find((e) => e.username && e.hasPassword && e.url && e.notes);
    expect(full).toBeDefined();
    const entry = full!;

    await entryList.open(entry.title);

    await expect(details.avatar()).toHaveText([...entry.title.trim()][0].toLocaleUpperCase());
    await expect(details.title()).toHaveText(entry.title);
    await expect(details.username()).toHaveText(entry.username);
    await expect(details.password()).toHaveText(DOTS);
    await expect(details.url()).toHaveText(entry.url);
    await expect(details.notes()).toBeDisplayed();
    await expect(details.notes()).not.toHaveText('');
    await expect(details.group()).toHaveText(entry.group!);
    await expect(details.created()).toHaveText(`Created ${await fullTime(entry.created)}`);
    await expect(details.modified()).toHaveText(`Modified ${await fullTime(entry.modified)}`);
    for (const action of [details.copyUsername(), details.copyPassword(), details.copyUsernameLarge(),
      details.copyPasswordLarge(), details.edit(), details.delete()]) {
      await expect(action).toBeDisplayed();
    }
  });

  it('US-06 AC2: empty fields are not shown', async () => {
    await startWithVault();
    await main.fab().click();
    await entryForm.fill({ title: 'Only a title' });
    await entryForm.saveEntry();

    await expect(details.title()).toHaveText('Only a title');
    for (const field of ['username', 'password', 'url', 'notes'] as const) {
      await expect(details.field(field)).not.toBeExisting();
    }
    await expect(details.group()).toBeDisplayed();
    // Nothing to copy, so no large copy buttons.
    await expect(details.copyUsernameLarge()).not.toBeExisting();
    await expect(details.copyPasswordLarge()).not.toBeExisting();
  });

  it('US-06 AC3: a short and a long password show the same 8 dots', async () => {
    await startWithVault();
    for (const [title, password] of [['Short password', 'Cy7'], ['Long password', `CANARY-entry-${'q'.repeat(51)}`]]) {
      await main.fab().click();
      await entryForm.fill({ title, password });
      await entryForm.saveEntry();

      await expect(details.title()).toHaveText(title);
      await expect(details.password()).toHaveText(DOTS);
      await systemBack();
    }
  });

  it('US-06 AC4: Reveal shows the password; it is hidden again after back and after a lock', async () => {
    const source = await startWithVault();
    const { title } = vaultEntries(source).find((e) => e.hasPassword)!;

    await entryList.open(title);
    // make_test_vault passwords look like CANARY-1a2b3c4d-7: the real one, not the dots.
    expect(await details.revealPassword()).toMatch(/^CANARY-[0-9a-f]{8}-\d+$/);

    // On the phone, another entry is only reached through back, so this covers both.
    await systemBack();
    await entryList.open(title);
    await expect(details.password()).toHaveText(DOTS);

    // The phone has no Lock button on the details screen: lock with a keyboard's Ctrl+L.
    // (The idle and background locks are platform tests.)
    await details.revealPassword();
    await browser.keys(['Control', 'l']);
    await expect(unlock.root()).toBeDisplayed();
    await unlock.unlockWith(TEST_PASSWORD);
    await entryList.open(title);
    await expect(details.password()).toHaveText(DOTS);
  });
  describe('on Android @android-platform', () => {
    it('US-06 AC5: a tap on the website opens it in the browser; FevLock stays on the details', async () => {
      const source = await startWithVault();
      const entry = vaultEntries(source).find((e) => e.url)!;
      await entryList.open(entry.title);
      const uid = adb.shell(`pm list packages -U ${config.appId}`).match(/uid:(\d+)/)![1];
      const mark = adb.logcatMark();

      await details.url().click();

      await browser.waitUntil(async () => !(await appInForeground()), { timeoutMsg: 'FevLock stayed in front' });
      // What Android started for FevLock. Logcat shows the address up to the host.
      let started = '';
      await browser.waitUntil(() => {
        started = adb.logcatSince(mark).split('\n').find((l) => l.includes('START u0') && l.includes(`from uid ${uid}`)) ?? '';
        return started !== '';
      }, { timeoutMsg: 'Android started nothing for FevLock' });
      expect(started).toContain('act=android.intent.action.VIEW');
      expect(started).toContain(`dat=${new URL(entry.url).origin}/`);
      // Which app opens web addresses is the device's choice: Chrome on the test AVDs, except
      // for a while after boot on API 28, where the Setup Wizard's web dialog takes them.
      // FevLock's part is to hand the address to another app.
      const handler = started.match(/cmp=([^/\s]+)\//)?.[1];
      expect(handler).toBeDefined();
      expect(handler).not.toBe(config.appId);

      adb.shell(`am force-stop ${handler}`);
      await returnToApp();
      // The page itself never left FevLock.
      await expect(details.root()).toBeDisplayed();
      await expect(details.title()).toHaveText(entry.title);
    });
  });
});
