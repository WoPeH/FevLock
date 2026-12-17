// Rows of the entry list (US-04). The list is windowed: only rows near the view are in the DOM.
import { swipe, longPress } from '../gestures.ts';
import { allByTestId, byTestId } from '../selectors.ts';

/** Text as an XPath 1.0 string literal, which has no escapes. */
const xpathLiteral = (text: string) =>
  !text.includes('"') ? `"${text}"` : !text.includes("'") ? `'${text}'` : `concat("${text.split('"').join(`", '"', "`)}")`;

export const entryList = {
  rows: () => allByTestId('entry-row'),
  swipeStrip: () => byTestId('swipe-action'),

  /** Titles of the rows in the DOM, top to bottom. */
  async titles(): Promise<string[]> {
    const rows = await this.rows();
    const out: string[] = [];
    for (const row of rows) out.push(await row.$('[data-testid="entry-title"]').getText());
    return out;
  },

  /** Every entry in the list, top to bottom: scrolls through the windowed list from the top,
   *  waiting after each step until rows cover the view. Leaves the list scrolled to the end. */
  async allRows(): Promise<{ id: string; title: string }[]> {
    return browser.execute(async (list: HTMLElement) => {
      const rowsCoverView = () => {
        const rows = list.querySelectorAll<HTMLElement>('[data-testid="entry-row"]');
        const last = rows[rows.length - 1];
        const atEnd = list.scrollTop + list.clientHeight >= list.scrollHeight - 1;
        return !!last && (atEnd || last.getBoundingClientRect().bottom >= list.getBoundingClientRect().bottom);
      };
      const settle = async () => {
        for (let i = 0; i < 60 && !rowsCoverView(); i++) await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
      };
      const out: { id: string; title: string }[] = [];
      const seen = new Set<string>();
      list.scrollTop = 0;
      await settle();
      for (;;) {
        for (const row of list.querySelectorAll<HTMLElement>('[data-testid="entry-row"]')) {
          const id = row.dataset.entryId ?? '';
          if (seen.has(id)) continue;
          seen.add(id);
          out.push({ id, title: row.querySelector('[data-testid="entry-title"]')?.textContent ?? '' });
        }
        if (list.scrollTop + list.clientHeight >= list.scrollHeight - 1) return out;
        list.scrollTop += Math.floor(list.clientHeight / 2);
        await settle();
      }
    }, (await byTestId('entry-list')) as unknown as HTMLElement);
  },

  /** The row with this exact title (it must be in the DOM). One query rather than one round trip
   *  per row: on a CI runner each took 0.3–0.4 s while a toast's bar moved, 20 s for a list. */
  async row(title: string): Promise<WebdriverIO.Element> {
    const row = $(`//*[@data-testid="entry-row"][.//*[@data-testid="entry-title"][normalize-space(.)=${xpathLiteral(title)}]]`);
    if (!(await row.isExisting())) throw new Error(`No row titled "${title}" in the list`);
    return row;
  },

  /** The heart of the row with this title (US-13): `data-favorite` is `true` or `false`. */
  async heart(title: string): Promise<WebdriverIO.Element> {
    return (await this.row(title)).$('[data-testid="entry-favorite"]');
  },

  /** Taps the row's heart (a change that is saved at once, US-13) and waits for it to turn. */
  async toggleHeart(title: string): Promise<void> {
    await this.scrollTo(title);
    const heart = await this.heart(title);
    const was = await heart.getAttribute('data-favorite');
    await heart.click();
    await expect(heart).toHaveAttribute('data-favorite', was === 'true' ? 'false' : 'true');
  },

  /** Brings the row with this title into the DOM: if it isn't there, scrolls the windowed list
   *  from the top until it is, then to the middle of the view. A row already in the DOM leaves
   *  the scroll position alone. */
  async scrollTo(title: string): Promise<void> {
    const found = await browser.execute(async (list: HTMLElement, wanted: string) => {
      const frame = () => new Promise(requestAnimationFrame);
      const rows = () => [...list.querySelectorAll<HTMLElement>('[data-testid="entry-row"]')];
      const find = () => rows().find((r) => r.querySelector('[data-testid="entry-title"]')?.textContent === wanted);
      const settle = async () => {
        for (let i = 0; i < 60; i++) {
          const last = rows().at(-1);
          const atEnd = list.scrollTop + list.clientHeight >= list.scrollHeight - 1;
          if (last && (atEnd || last.getBoundingClientRect().bottom >= list.getBoundingClientRect().bottom)) break;
          await frame();
        }
        await frame();
      };
      if (find()) return true;
      list.scrollTop = 0;
      await settle();
      for (;;) {
        const row = find();
        if (row) {
          row.scrollIntoView({ block: 'center' });
          await settle();
          return true;
        }
        if (list.scrollTop + list.clientHeight >= list.scrollHeight - 1) return false;
        list.scrollTop += Math.floor(list.clientHeight / 2);
        await settle();
      }
    }, (await byTestId('entry-list')) as unknown as HTMLElement, title);
    if (!found) throw new Error(`No entry titled "${title}" in the list`);
  },

  /** Opens the details of the entry with this title, scrolling to it first. */
  async open(title: string): Promise<void> {
    await this.scrollTo(title);
    await (await this.row(title)).click();
    await byTestId('entry-detail').waitForDisplayed();
  },

  /** The row with this title, scrolled to the middle of the list (as far as the list scrolls), for
   *  a gesture. A person touches a row in view, not one half under the bottom bar; and after a
   *  copy Android shows its clipboard preview over the bottom left corner for a few seconds. */
  async inView(title: string): Promise<WebdriverIO.Element> {
    await this.scrollTo(title);
    await browser.execute(async (row: HTMLElement) => {
      row.scrollIntoView({ block: 'center' });
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    }, (await this.row(title)) as unknown as HTMLElement);
    return this.row(title);
  },

  /** Swipe left: delete with Undo (US-16 AC 5). */
  async swipeToDelete(title: string): Promise<void> {
    await swipe(await this.inView(title), 'left');
  },

  /** Swipe right: copy the password (US-16 AC 5). */
  async swipeToCopy(title: string): Promise<void> {
    await swipe(await this.inView(title), 'right');
  },

  /** Long-press: the row's menu as a bottom sheet (US-16 AC 6). */
  async openMenu(title: string): Promise<void> {
    await longPress(await this.inView(title));
    await byTestId('context-menu').waitForDisplayed();
  },
};
