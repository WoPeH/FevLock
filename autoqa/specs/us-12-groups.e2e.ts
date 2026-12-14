import { rememberedVaultPath, startFresh, startWithVault } from '../support/app.ts';
import { toWebview } from '../support/contexts.ts';
import {
  contextMenu, create, details, entryForm, entryList, groups, main, toast, welcome, type ShownGroup,
} from '../support/screens/index.ts';
import { checkVault, pullAppFile, TEST_PASSWORD, vaultEntries, vaultGroups, type VaultEntry, type VaultGroup } from '../support/vault.ts';

type GroupData = Pick<VaultGroup, 'name' | 'isDefault' | 'entries'>;

/** The order of AC 2, worked out here and not taken from the app: the default group first,
 *  then the others A–Z ignoring case. */
function inShownOrder(list: GroupData[]): ShownGroup[] {
  const key = (g: GroupData) => g.name.toLowerCase();
  const others = list.filter((g) => !g.isDefault).sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return [...list.filter((g) => g.isDefault), ...others].map((g) => ({ name: g.name, count: g.entries, isDefault: g.isDefault }));
}

/** Waits until the Groups tab shows exactly these rows. */
async function expectShown(expected: ShownGroup[]): Promise<void> {
  let shown: ShownGroup[] = [];
  try {
    await browser.waitUntil(async () => {
      shown = await groups.shown();
      return JSON.stringify(shown) === JSON.stringify(expected);
    }, { timeout: 5000 });
  } catch {
    // The expect below shows the difference.
  }
  expect(shown).toEqual(expected);
}

const savedFile = () => pullAppFile(rememberedVaultPath());
const savedGroups = () => vaultGroups(savedFile());
const savedEntries = () => vaultEntries(savedFile());
const idsOf = (list: { id: string }[]) => list.map((e) => e.id).sort();
const idsIn = (list: VaultEntry[], group: string) => idsOf(list.filter((e) => e.group === group));

/** Waits until the saved vault's groups pass `check`. */
async function expectSavedGroups(check: (saved: VaultGroup[]) => boolean, what: string): Promise<void> {
  await browser.waitUntil(() => check(savedGroups()), { timeout: 5000, timeoutMsg: `The saved vault does not have ${what}` });
}

describe('US-12 Organize entries into groups @groups', () => {
  it('US-12 AC1: a new vault has one group, General, the default group', async () => {
    await startFresh();
    await toWebview();
    await welcome.createButton().click();
    await create.createVault('Groups', TEST_PASSWORD);

    await groups.open();

    expect(await groups.shown()).toEqual([{ name: 'General', count: 0, isDefault: true }]);
    expect(savedGroups()).toEqual([expect.objectContaining({ name: 'General', isDefault: true, entries: 0 })]);
  });

  describe('in a vault with four groups', () => {
    let stored: VaultGroup[];
    let entries: VaultEntry[];

    beforeEach(async () => {
      const source = await startWithVault();
      stored = vaultGroups(source);
      entries = vaultEntries(source);
    });

    it('US-12 AC2: the Groups tab lists each group with its count, the default group first, the others A–Z', async () => {
      // make_test_vault stores them as General, Work, Banking, Shopping: the order on screen is the app's.
      expect(stored.map((g) => g.name).sort()).toEqual(['Banking', 'General', 'Shopping', 'Work']);

      await groups.open();

      expect(await groups.shown()).toEqual(inShownOrder(stored));
    });

    it('US-12 AC3: + New group saves the name without its outer spaces, in its A–Z place ignoring case', async () => {
      await groups.open();
      await groups.newGroup().click();
      await expect(groups.nameInput()).toBeFocused();

      await groups.enterName('  cards  ');

      await expect(groups.nameInput()).not.toBeExisting();
      // General, Banking, cards, Shopping, Work: a case-sensitive sort would put "cards" last.
      await expectShown(inShownOrder([...stored, { name: 'cards', isDefault: false, entries: 0 }]));
      await expectSavedGroups((saved) => saved.some((g) => g.name === 'cards'), 'a group named "cards"');
      expect(savedGroups()).toHaveLength(5);
    });

    it('US-12 AC3: a name in use, in other case and with a space, is rejected and nothing is saved', async () => {
      const before = checkVault(savedFile());
      await groups.open();
      await groups.newGroup().click();

      await groups.enterName('work ');

      await expect(groups.nameError()).toHaveText('A group with this name already exists');
      await expect(groups.nameInput()).toBeDisplayed();
      await expectShown(inShownOrder(stored));
      expect(checkVault(savedFile())).toEqual(before);
    });

    it('US-12 AC4: Rename in a group\'s long-press menu renames it; its entries stay in it', async () => {
      const shopping = stored.find((g) => g.name === 'Shopping')!;
      await groups.open();
      await groups.openMenu('Shopping');
      await expect(contextMenu.title()).toHaveText('Shopping');

      await contextMenu.renameGroup().click();
      await expect(groups.nameInput()).toHaveValue('Shopping');
      await groups.enterName('Online');

      await expectShown(inShownOrder(stored.map((g) => (g.id === shopping.id ? { ...g, name: 'Online' } : g))));
      await expectSavedGroups((saved) => saved.some((g) => g.id === shopping.id && g.name === 'Online'), 'Shopping renamed to Online');
      expect(idsIn(savedEntries(), 'Online')).toEqual(idsIn(entries, 'Shopping'));
    });

    it('US-12 AC4: Delete in a group\'s long-press menu removes an empty group without asking', async () => {
      await groups.open();
      await groups.newGroup().click();
      await groups.enterName('Travel');
      await expectSavedGroups((saved) => saved.some((g) => g.name === 'Travel'), 'the new group Travel');
      await groups.openMenu('Travel');

      await contextMenu.deleteGroup().click();

      await expect(toast.message('info')).toHaveText('Group deleted');
      expect(await groups.deleteDialog().isExisting()).toBe(false);
      await expectShown(inShownOrder(stored));
      await expectSavedGroups((saved) => !saved.some((g) => g.name === 'Travel'), 'Travel deleted');
    });

    it('US-12 AC5: deleting a group with entries asks first, then moves them, unchanged, to the default group', async () => {
      const work = idsIn(entries, 'Work');
      expect(work.length).toBeGreaterThan(1);
      await groups.open();
      await groups.openMenu('Work');
      await contextMenu.deleteGroup().click();

      await expect(groups.deleteDialog()).toBeDisplayed();
      await expect(groups.deleteTitle()).toHaveText('Delete "Work"?');
      await expect(groups.deleteMessage()).toHaveText(`Its ${work.length} entries move to General. No entries are deleted.`);
      // Cancel keeps the group.
      await groups.deleteCancel().click();
      await expect(groups.deleteDialog()).not.toBeExisting();
      await expectShown(inShownOrder(stored));

      await groups.openMenu('Work');
      await contextMenu.deleteGroup().click();
      await groups.deleteConfirm().click();

      await expect(toast.message('info')).toHaveText(`Group deleted. ${work.length} entries moved to General`);
      const after = stored.filter((g) => g.name !== 'Work').map((g) => (g.isDefault ? { ...g, entries: g.entries + work.length } : g));
      await expectShown(inShownOrder(after));
      await expectSavedGroups((saved) => saved.length === 3, 'three groups');
      // Every entry is still there; the moved ones differ only in their group.
      const moved = new Set(work);
      expect(savedEntries()).toEqual(entries.map((e) => (moved.has(e.id) ? { ...e, group: 'General' } : e)));
    });

    it('US-12 AC6: the default group can be renamed, but its Delete is disabled with a hint', async () => {
      const before = checkVault(savedFile());
      await groups.open();
      await groups.openMenu('General');

      await expect(contextMenu.deleteGroup()).toHaveAttribute('aria-disabled', 'true');
      await expect(contextMenu.deleteGroupHint()).toHaveText("The default group can't be deleted");
      await contextMenu.deleteGroup().click();
      // It does nothing: the menu stays open, no dialog, nothing saved.
      await expect(contextMenu.root()).toBeDisplayed();
      expect(await groups.deleteDialog().isExisting()).toBe(false);
      expect(checkVault(savedFile())).toEqual(before);

      await contextMenu.renameGroup().click();
      await groups.enterName('Personal');

      // Still first: the default group, not A–Z.
      await expectShown(inShownOrder(stored.map((g) => (g.isDefault ? { ...g, name: 'Personal' } : g))));
      await expectSavedGroups((saved) => saved.some((g) => g.isDefault && g.name === 'Personal'), 'the default group named Personal');
    });

    it('US-12 AC7, US-16 AC2: a group opened from the Groups tab lists only its entries', async () => {
      await groups.open();
      for (const group of stored) {
        await main.openGroup(group.name);

        expect(idsOf(await entryList.allRows())).toEqual(idsIn(entries, group.name));
        expect(await main.countValue()).toBe(group.entries);

        await main.back().click();
        await groups.root().waitForDisplayed();
      }
    });

    it('US-12 AC8: the Group field in the edit form moves an entry to another group', async () => {
      const entry = entries.find((e) => e.group === 'Banking')!;
      await entryList.open(entry.title);
      await details.edit().click();
      await expect(entryForm.root()).toBeDisplayed();
      expect(await entryForm.groupName()).toBe('Banking');

      await entryForm.chooseGroup('Work');
      await entryForm.saveEntry();

      await expect(details.group()).toHaveText('Work');
      await browser.waitUntil(() => savedEntries().find((e) => e.id === entry.id)?.group === 'Work', {
        timeout: 5000, timeoutMsg: 'The saved vault does not have the entry in Work',
      });
      // Only the group changed (and the modified time, as with any edit).
      const saved = savedEntries().find((e) => e.id === entry.id)!;
      expect({ ...saved, modified: entry.modified }).toEqual({ ...entry, group: 'Work' });
      await details.back().click();
      await groups.open();
      await expectShown(inShownOrder(stored.map((g) => ({
        ...g, entries: g.entries + (g.name === 'Work' ? 1 : g.name === 'Banking' ? -1 : 0),
      }))));
    });
  });
});
