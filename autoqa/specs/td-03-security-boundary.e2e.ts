// TD-03 security boundary: "the UI never receives a stored password unless the user asks to see
// it". Checked in what the page shows (its HTML and field values) and in what the Rust side
// sends it (every reply and event, support/boundary.ts). Seeded passwords are canaries.
import { startWithVault } from '../support/app.ts';
import { pageText, recordedReplies, recordReplies } from '../support/boundary.ts';
import { closeKeyboard, systemBack } from '../support/contexts.ts';
import { details, DOTS, entryForm, entryList, main, unlock } from '../support/screens/index.ts';
import { CANARY } from '../support/secrets.ts';
import { TEST_PASSWORD, vaultEntries, type VaultEntry } from '../support/vault.ts';

describe('TD-03 security boundary @security', () => {
  let entry: VaultEntry;

  /** Where a canary is in the page or in a reply; empty lists when there is none. */
  async function canaries(where: string) {
    const page = await pageText();
    return {
      where,
      page: page.includes(CANARY) ? page.slice(page.indexOf(CANARY) - 60, page.indexOf(CANARY) + 60) : '',
      replies: (await recordedReplies()).filter((reply) => reply.includes(CANARY)),
    };
  }

  beforeEach(async () => {
    const source = await startWithVault({ unlocked: false });
    // From the unlock on, so the replies that fill the list are recorded too.
    await recordReplies();
    await unlock.unlockWith(TEST_PASSWORD);
    entry = vaultEntries(source).find((e) => e.hasPassword && e.title.trim().length > 3)!;
    expect(entry).toBeDefined();
  });

  it('TD-03: no stored password reaches the page before Reveal: list, search results, details, edit form', async () => {
    await expect(main.list()).toBeDisplayed();
    expect(await canaries('list')).toEqual({ where: 'list', page: '', replies: [] });

    await main.search().setValue(entry.title);
    await expect(main.title()).toHaveText('Results');
    await closeKeyboard();
    expect(await canaries('search results')).toEqual({ where: 'search results', page: '', replies: [] });

    await entryList.open(entry.title);
    await expect(details.password()).toHaveText(DOTS);
    expect(await canaries('details')).toEqual({ where: 'details', page: '', replies: [] });

    await details.edit().click();
    await expect(entryForm.root()).toBeDisplayed();
    expect(await canaries('edit form')).toEqual({ where: 'edit form', page: '', replies: [] });
  });

  it('TD-03: Reveal brings that one password into the page; it is gone from the page once the details close', async () => {
    await entryList.open(entry.title);
    const password = await details.revealPassword();

    // The checks above can see a password: here it is in the page and in one reply.
    expect(password).toMatch(/^CANARY-[0-9a-f]{8}-\d+$/);
    expect(await pageText()).toContain(password);
    expect((await recordedReplies()).filter((reply) => reply.includes(CANARY))).toEqual([JSON.stringify(password)]);

    await systemBack();
    await expect(details.root()).not.toBeDisplayed();
    expect((await canaries('list after the details')).page).toBe('');
  });
});
