import { startWithVault } from '../support/app.ts';
import { entryForm, entryList, main } from '../support/screens/index.ts';
import { checkVault, vaultEntries } from '../support/vault.ts';

/** Compares strings by code point, as Rust compares `String`s. */
function byCodePoint(a: string, b: string): number {
  const x = [...a], y = [...b];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i].codePointAt(0)! - y[i].codePointAt(0)!;
    if (d) return d;
  }
  return x.length - y.length;
}

/** The documented rule for the row's time: "just now", "5m ago", "3h ago", "3d ago", "2w ago",
 *  then a date ("8 Dec", or "8 Dec 2024" in another year). Runs on the device: its clock,
 *  time zone and date format. */
function relativeTimes(isos: string[]): Promise<string[]> {
  return browser.execute((list: string[]) => list.map((iso) => {
    const time = Date.parse(iso), ago = Math.max(0, Date.now() - time);
    const m = 60_000, h = 60 * m, d = 24 * h, w = 7 * d;
    if (ago < m) return 'just now';
    if (ago < h) return `${Math.floor(ago / m)}m ago`;
    if (ago < d) return `${Math.floor(ago / h)}h ago`;
    if (ago < w) return `${Math.floor(ago / d)}d ago`;
    if (ago < 5 * w) return `${Math.floor(ago / w)}w ago`;
    const date = new Date(time);
    const sameYear = date.getFullYear() === new Date().getFullYear();
    return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
  }), isos);
}

describe('US-04 Browse entries @browse', () => {
  it('US-04 AC1, AC3: after unlock All is selected and every entry is listed, A–Z ignoring case', async () => {
    const source = await startWithVault({ count: 100 });
    const report = checkVault(source);
    if (!report.ok) throw new Error(report.message);
    // Only meaningful if a case-sensitive sort would give another order ("eBay", "iCloud").
    expect(report.titles.some((t) => t[0] !== t[0].toUpperCase())).toBe(true);

    await expect(main.navAll()).toHaveAttribute('aria-current', 'page');
    await expect(main.title()).toHaveText('All entries');
    expect(await main.countValue()).toBe(100);

    const shown = (await entryList.allRows()).map((r) => r.title);
    const aToZ = [...report.titles].sort((a, b) => byCodePoint(a.toLowerCase(), b.toLowerCase()) || byCodePoint(a, b));
    expect(shown).toEqual(aToZ);
  });

  it('US-04 AC2: a row shows the letter avatar, title, muted username below it, heart and time', async () => {
    const source = await startWithVault({ count: 100 });
    const entries = new Map(vaultEntries(source).map((e) => [e.id, e]));

    const rows = await browser.execute(() => [...document.querySelectorAll<HTMLElement>('[data-testid="entry-row"]')].map((row) => {
      const part = (id: string) => row.querySelector<HTMLElement>(`[data-testid="${id}"]`);
      const title = part('entry-title')!, user = part('entry-username'), avatar = part('entry-avatar')!;
      return {
        id: row.dataset.entryId!,
        title: title.textContent,
        username: user?.textContent ?? '',
        usernameBelowTitle: user ? user.getBoundingClientRect().top >= title.getBoundingClientRect().bottom - 1 : true,
        usernameMuted: user ? getComputedStyle(user).color !== getComputedStyle(title).color : true,
        letter: avatar.textContent!.trim(),
        colour: avatar.style.getPropertyValue('background'),
        favorite: part('entry-favorite')!.dataset.favorite === 'true',
        // Phones have no website column (below 600 px).
        domainShown: getComputedStyle(part('entry-domain')!).display !== 'none',
        modified: part('entry-modified')!.textContent,
      };
    }));
    const isos = rows.map((r) => entries.get(r.id)!.modified);
    // Read the expected times before and after: a minute can pass in between.
    const [before, after] = [await relativeTimes(isos), await relativeTimes(isos)];

    // The rows on screen must include the cases worth checking.
    const seen = rows.map((r) => entries.get(r.id)!);
    expect(seen.some((e) => e.favorite) && seen.some((e) => !e.favorite)).toBe(true);
    expect(seen.some((e) => !e.username)).toBe(true);
    expect(rows.some((r) => r.modified.endsWith('ago'))).toBe(true);

    rows.forEach((row, i) => {
      const entry = entries.get(row.id)!;
      expect(row).toMatchObject({
        title: entry.title,
        username: entry.username,
        usernameBelowTitle: true,
        usernameMuted: true,
        letter: [...entry.title.trim()][0].toLocaleUpperCase(),
        colour: expect.stringMatching(/^var\(--avatar-[1-8]\)$/),
        favorite: entry.favorite,
        domainShown: false,
      });
      expect([before[i], after[i]]).toContain(row.modified);
    });
  });

  it('US-04 AC6: an empty vault shows "No entries yet" and Add entry, which opens the add form', async () => {
    await startWithVault({ count: 0 });

    await expect(main.empty()).toBeDisplayed();
    await expect(main.empty()).toHaveText(expect.stringContaining('No entries yet'));
    await main.emptyAddEntry().click();
    await expect(entryForm.root()).toHaveAttribute('data-mode', 'add');
  });

  it('US-04 AC6: a view with no entries shows the same empty state (Favorites, no favorites)', async () => {
    const source = await startWithVault({ count: 3 });
    expect(checkVault(source)).toMatchObject({ ok: true, entries: 3, favorites: 0 });

    await main.navFavorites().click();

    await expect(main.empty()).toBeDisplayed();
    await expect(main.empty()).toHaveText(expect.stringContaining('No entries yet'));
    await expect(main.emptyAddEntry()).toBeDisplayed();
  });
});
