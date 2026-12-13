import { startWithVault } from '../support/app.ts';
import { systemBack } from '../support/contexts.ts';
import { details, entryList, main } from '../support/screens/index.ts';

describe('US-06 View entry details @details', () => {
  beforeEach(async () => {
    await startWithVault({ count: 100 });
  });

  it('US-06 AC1, US-16 AC3: a tap opens the details; system back returns at the same scroll position @smoke', async () => {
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
});
