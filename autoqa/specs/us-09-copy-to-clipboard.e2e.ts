import { startWithVault } from '../support/app.ts';
import { readClipboard, writeClipboard } from '../support/clipboard.ts';
import { details, entryList, toast } from '../support/screens/index.ts';
import { vaultEntries, type VaultEntry } from '../support/vault.ts';

describe('US-09 Copy username / password @details', () => {
  let entry: VaultEntry;

  beforeEach(async () => {
    const source = await startWithVault();
    entry = vaultEntries(source).find((e) => e.username && e.hasPassword)!;
    await entryList.open(entry.title);
  });

  it('US-09 AC1: the large copy buttons copy the username and the password', async () => {
    await writeClipboard('autoqa-before-copy');
    await details.copyUsernameLarge().click();
    await browser.waitUntil(async () => (await readClipboard()) === entry.username,
      { timeoutMsg: 'The username was not copied' });

    await details.copyPasswordLarge().click();
    const password = await details.revealPassword();
    await browser.waitUntil(async () => (await readClipboard()) === password,
      { timeoutMsg: 'The password was not copied' });
  });

  it('US-09 AC3: copying the password shows "clears in 30s" with a bar that shrinks over 30 s', async () => {
    await details.copyPasswordLarge().click();

    await expect(toast.message('copy')).toHaveText('Password copied — clears in 30s');
    const bar = (await toast.bar('copy')) as unknown as HTMLElement;
    const width = () => browser.execute((el: HTMLElement) => el.getBoundingClientRect().width, bar);
    const full = await browser.execute((el: HTMLElement) => el.getBoundingClientRect().width,
      (await toast.of('copy')) as unknown as HTMLElement);
    const first = await width();
    const start = Date.now();
    await browser.pause(3000);
    const second = await width();
    const elapsed = (Date.now() - start) / 1000;

    expect(second).toBeLessThan(first);
    // At 30 s for the whole width, the bar loses 1/30 of it per second (half to double, for
    // the time the commands take).
    const perSecond = (first - second) / full / elapsed;
    expect(perSecond).toBeGreaterThan(1 / 60);
    expect(perSecond).toBeLessThan(1 / 15);
  });

  it('US-09 AC4: a copy button shows a checkmark for about a second', async () => {
    for (const button of [details.copyUsername, details.copyPassword, details.copyUsernameLarge, details.copyPasswordLarge]) {
      // Timed inside the page, from the checkmark appearing to it going: WebDriver round trips
      // and the copy itself would otherwise be counted too.
      const el = (await button()) as unknown as HTMLElement;
      await browser.execute((b: HTMLElement) => {
        const w = window as unknown as { checkmark: { on?: number; off?: number } };
        w.checkmark = {};
        new MutationObserver(() => {
          if (b.dataset.copied === 'true') w.checkmark.on ??= performance.now();
          else if (w.checkmark.on) w.checkmark.off ??= performance.now();
        }).observe(b, { attributes: true, attributeFilter: ['data-copied'] });
      }, el);

      await button().click();

      await expect(button()).toHaveAttribute('data-copied', 'true');
      let shown = 0;
      await browser.waitUntil(async () => {
        const { on, off } = await browser.execute(() => (window as unknown as { checkmark: { on?: number; off?: number } }).checkmark);
        shown = on && off ? off - on : 0;
        return shown > 0;
      }, { timeout: 5000, timeoutMsg: 'The checkmark did not go away' });
      expect(shown).toBeGreaterThan(800);
      expect(shown).toBeLessThan(1500);
    }
  });
});
