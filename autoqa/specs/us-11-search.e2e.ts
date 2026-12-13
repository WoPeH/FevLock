import { adb } from '../support/adb.ts';
import { config } from '../support/config.ts';
import { readAppConfig, startWithVault } from '../support/app.ts';
import { closeKeyboard, systemBack } from '../support/contexts.ts';
import { entryList, main } from '../support/screens/index.ts';
import { vaultEntries, type VaultEntry } from '../support/vault.ts';

const FIELDS = ['title', 'username', 'url', 'notes'] as const;
type Field = (typeof FIELDS)[number];

/** The rule of AC2: any part of title, username, URL or notes, ignoring case. */
const contains = (text: string, query: string) => text.toLowerCase().includes(query.toLowerCase());
const matches = (e: VaultEntry, query: string) => FIELDS.some((f) => contains(e[f], query));
const idsOf = (entries: { id: string }[]) => entries.map((e) => e.id).sort();

/** A query, in upper case, that some entry matches through this field only: finding that entry
 *  proves the field is searched. */
function queryOnlyIn(entries: VaultEntry[], field: Field): string {
  for (const e of entries) {
    const text = e[field];
    for (let len = 4; len <= 6; len++) {
      for (let i = 0; i + len <= text.length; i++) {
        const part = text.slice(i, i + len);
        if (!/^[A-Za-z]+$/.test(part)) continue;
        if (FIELDS.every((f) => f === field || !contains(e[f], part))) return part.toUpperCase();
      }
    }
  }
  throw new Error(`No entry can be found through its ${field} alone`);
}

/** Waits until the list shows exactly these entries (scrolling through it). */
async function expectShown(expected: string[]): Promise<void> {
  let shown: string[] = [];
  const same = () => shown.length === expected.length && shown.every((id, i) => id === expected[i]);
  try {
    await browser.waitUntil(async () => {
      shown = idsOf(await entryList.allRows());
      return same();
    }, { timeout: 5000 });
  } catch {
    // The expect below shows the difference.
  }
  expect(shown).toEqual(expected);
}

describe('US-11 Search @browse', () => {
  let entries: VaultEntry[];

  beforeEach(async () => {
    entries = vaultEntries(await startWithVault());
  });

  const resultsFor = (query: string) => idsOf(entries.filter((e) => matches(e, query)));

  it('US-11 AC1, AC2: the search field is above the list and filters it as you type', async () => {
    const field = await main.search().getLocation();
    const list = await main.list().getLocation();
    expect(field.y).toBeLessThan(list.y);
    const query = queryOnlyIn(entries, 'title');

    for (let i = 1; i <= query.length; i++) {
      await main.search().addValue(query[i - 1]);
      await expectShown(resultsFor(query.slice(0, i)));
    }
    await expect(main.title()).toHaveText('Results');
    expect(await main.countValue()).toBe(resultsFor(query).length);
  });

  it('US-11 AC2: it finds any part of the title, username, website or notes, ignoring case', async () => {
    for (const field of FIELDS) {
      const query = queryOnlyIn(entries, field);

      await main.search().setValue(query);

      await expectShown(resultsFor(query));
    }
  });

  it('US-11 AC3: a search covers all entries, not only the open group', async () => {
    await main.openGroup('Banking');
    await expectShown(idsOf(entries.filter((e) => e.group === 'Banking')));
    const query = queryOnlyIn(entries.filter((e) => e.group !== 'Banking'), 'title');

    await main.search().setValue(query);

    await expectShown(resultsFor(query));
    expect(entries.some((e) => e.group !== 'Banking' && matches(e, query))).toBe(true);
  });

  it('US-11 AC4: the matching text in titles and usernames is highlighted', async () => {
    const query = 'O';

    await main.search().setValue(query);
    await expectShown(resultsFor(query));

    const parts = await browser.execute(() =>
      [...document.querySelectorAll('[data-testid="entry-title"], [data-testid="entry-username"]')].map((el) => ({
        text: el.textContent ?? '',
        marked: [...el.querySelectorAll('mark')].map((m) => m.textContent ?? '').join(''),
      })));
    for (const { text, marked } of parts) {
      const count = text.toLowerCase().split(query.toLowerCase()).length - 1;
      expect(marked.toLowerCase()).toBe(query.toLowerCase().repeat(count));
    }
    expect(parts.filter((p) => p.marked !== '').length).toBeGreaterThan(1);
  });

  it('US-11 AC5: when nothing matches, the list says so', async () => {
    expect(resultsFor('zzqx')).toEqual([]);

    await main.search().setValue('zzqx');

    await expect(main.searchEmpty()).toBeDisplayed();
    await expect(main.searchEmpty()).toHaveText(expect.stringContaining("No entries match 'zzqx'"));
    await expect(entryList.rows()).toBeElementsArrayOfSize(0);
  });

  it('US-11 AC6: × clears the search and the group comes back', async () => {
    await main.openGroup('Work');
    const work = idsOf(entries.filter((e) => e.group === 'Work'));
    await main.search().setValue(queryOnlyIn(entries, 'url'));
    await expect(main.title()).toHaveText('Results');

    await main.searchClear().click();

    await expect(main.search()).toHaveValue('');
    await expect(main.title()).toHaveText('Work');
    await expectShown(work);
  });

  it('US-11 AC6: system back clears the search and the group comes back', async () => {
    await main.openGroup('Shopping');
    const shopping = idsOf(entries.filter((e) => e.group === 'Shopping'));
    await main.search().setValue(queryOnlyIn(entries, 'url'));
    await expect(main.title()).toHaveText('Results');
    await closeKeyboard();

    await systemBack();

    await expect(main.search()).toHaveValue('');
    await expect(main.title()).toHaveText('Shopping');
    await expectShown(shopping);
  });

  it('US-11 AC8: the query is not stored in the app\'s files or written to logcat', async () => {
    const mark = adb.logcatMark();
    const query = 'CANARY-query-5e2b';

    await main.search().setValue(query);
    await expect(main.searchEmpty()).toBeDisplayed();
    await main.lockVault();

    expect(adb.logcatSince(mark)).not.toContain(query);
    expect(JSON.stringify(readAppConfig())).not.toContain(query);
    // adbd logs every shell command: spell the pattern so the command itself doesn't hold the query.
    const pattern = `${query.slice(0, -1)}[${query.slice(-1)}]`;
    expect(adb.runAs(config.appId, `grep -rl '${pattern}' . 2>/dev/null || true`).trim()).toBe('');
  });
});
