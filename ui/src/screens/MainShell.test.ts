import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { emit } from '@tauri-apps/api/event';
import MainShell from './MainShell.svelte';
import { OVERVIEW, detailOf, fakeBackend, fail, summary, type Handler } from '../test/ipc';
import type { EntryInput, EntrySummary, GroupInfo, SearchHit, VaultOverview, View } from '../lib/api';

/** Like the Rust core: titles only here, ignoring case, with the match positions. */
function searchIn(entries: EntrySummary[], query: string): SearchHit[] {
  const q = query.toLowerCase();
  return entries
    .filter((e) => e.title.toLowerCase().includes(q))
    .map((e) => {
      const start = e.title.toLowerCase().indexOf(q);
      return { ...e, titleRanges: [{ start, end: start + q.length }], usernameRanges: [] };
    });
}

interface SetupOptions {
  entries?: EntrySummary[];
  /** Name and id per group; the first is the default group. Counts come from the entries. */
  groups?: { id: string; name: string }[];
  overview?: VaultOverview;
  handlers?: Record<string, Handler>;
  /** Feed each new overview back in, as App does (sidebar counts, group names). */
  live?: boolean;
}

/** A fake vault in memory: enough of the Rust side for the main view. */
function setup(options: SetupOptions = {}) {
  let entries = options.entries ?? [summary(1, { title: 'GitHub' }), summary(2, { title: 'Netflix' })];
  let groups = options.groups ?? [{ id: 'g1', name: 'General' }];
  let nextId = 100;
  const overview = (): VaultOverview => ({
    ...OVERVIEW,
    entryCount: entries.length,
    favoriteCount: entries.filter((e) => e.favorite).length,
    groups: groups.map(
      (g, i): GroupInfo => ({ ...g, entryCount: entries.filter((e) => e.groupId === g.id).length, isDefault: i === 0 }),
    ),
  });
  const listFor = (view: View) =>
    view.kind === 'favorites'
      ? entries.filter((e) => e.favorite)
      : view.kind === 'group'
        ? entries.filter((e) => e.groupId === view.id)
        : entries;
  const calls = fakeBackend(
    {
      list_entries: ({ view }) => listFor(view as View),
      add_group: ({ name }) => {
        const id = `g${nextId++}`;
        groups = [...groups, { id, name: (name as string).trim() }];
        return { overview: overview(), id };
      },
      rename_group: ({ id, name }) => {
        groups = groups.map((g) => (g.id === id ? { ...g, name: name as string } : g));
        return { overview: overview(), id: null };
      },
      move_entry: ({ id, groupId }) => {
        entries = entries.map((e) => (e.id === id ? { ...e, groupId: groupId as string } : e));
        return { overview: overview(), id: null };
      },
      delete_group: ({ id }) => {
        groups = groups.filter((g) => g.id !== id);
        entries = entries.map((e) => (e.groupId === id ? { ...e, groupId: groups[0].id } : e));
        return { overview: overview(), id: null };
      },
      search_entries: ({ query }) => searchIn(entries, query as string),
      entry_detail: ({ id }) => detailOf(entries.find((e) => e.id === id)!),
      add_entry: ({ entry }) => {
        const input = entry as EntryInput;
        const id = `new${nextId++}`;
        entries = [...entries, summary(nextId, { id, title: input.title })].sort((a, b) => a.title.localeCompare(b.title));
        return { overview: overview(), id };
      },
      update_entry: ({ id, entry }) => {
        const input = entry as EntryInput;
        entries = entries.map((e) => (e.id === id ? { ...e, title: input.title } : e));
        return { overview: overview(), id: null };
      },
      delete_entry: ({ id }) => {
        entries = entries.filter((e) => e.id !== id);
        return { overview: overview(), id: null };
      },
      set_favorite: ({ id, favorite }) => {
        entries = entries.map((e) => (e.id === id ? { ...e, favorite: favorite as boolean } : e));
        return { overview: overview(), id: null };
      },
      undo_delete: ({ id }) => {
        entries = [...entries, summary(1, { id: id as string, title: 'GitHub' })];
        return { overview: overview(), id };
      },
      ...options.handlers,
    },
    { events: true },
  );
  const props = { overview: options.overview ?? overview(), onlock: vi.fn(), onoverview: vi.fn() };
  const result = render(MainShell, { props });
  if (options.live) props.onoverview.mockImplementation((next) => void result.rerender({ overview: next }));
  return { calls, props, user: userEvent.setup() };
}

/** By title text, also when a search highlight splits it into several elements. */
const row = async (title: string) =>
  (await screen.findAllByTestId('entry-row')).find((r) => within(r).getByTestId('entry-title').textContent === title)!;

describe('MainShell', () => {
  it('lists all entries after unlock (US-04 AC 1)', async () => {
    const { calls } = setup();
    expect(await screen.findAllByTestId('entry-row')).toHaveLength(2);
    expect(screen.getByTestId('list-title')).toHaveTextContent('All entries');
    expect(screen.getByTestId('sidebar-all')).toHaveAttribute('aria-current', 'page');
    expect(calls.find((c) => c.cmd === 'list_entries')?.args).toEqual({ view: { kind: 'all' } });
  });

  it('shows the empty state with Add entry (US-04 AC 6)', async () => {
    const { user } = setup({ entries: [] });
    expect(await screen.findByTestId('list-empty')).toHaveTextContent('No entries yet');
    await user.click(screen.getByTestId('list-add-entry'));
    expect(await screen.findByTestId('entry-form')).toHaveAttribute('data-mode', 'add');
  });

  it('switches views from the sidebar', async () => {
    const { calls, user } = setup();
    await screen.findAllByTestId('entry-row');
    await user.click(screen.getByTestId('sidebar-favorites'));
    await user.click(screen.getByTestId('sidebar-group'));
    const views = calls.filter((c) => c.cmd === 'list_entries').map((c) => c.args.view);
    expect(views).toEqual([{ kind: 'all' }, { kind: 'favorites' }, { kind: 'group', id: 'g1' }]);
    expect(screen.getByTestId('list-title')).toHaveTextContent('General');
  });

  it('opens details on click; Esc closes and keeps the selection (US-06 AC 1, AC 7)', async () => {
    const { user } = setup();
    await user.click(await row('Netflix'));
    expect(await screen.findByTestId('detail-title')).toHaveTextContent('Netflix');
    expect(screen.getByTestId('panel')).toHaveAttribute('data-mode', 'detail');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('panel')).not.toBeInTheDocument());
    expect(await row('Netflix')).toHaveAttribute('aria-selected', 'true');
  });

  it('adds with Ctrl+N: saved, selected and shown (US-05 AC 1, AC 4)', async () => {
    const { calls, props, user } = setup();
    await screen.findAllByTestId('entry-row');
    await user.keyboard('{Control>}n{/Control}');
    await user.type(await screen.findByTestId('form-title'), 'Dropbox');
    await user.click(screen.getByTestId('form-save'));
    expect(await screen.findByTestId('detail-title')).toHaveTextContent('Dropbox');
    expect(calls.find((c) => c.cmd === 'add_entry')?.args.entry).toMatchObject({ title: 'Dropbox', groupId: 'g1' });
    expect(props.onoverview).toHaveBeenCalledWith(expect.objectContaining({ entryCount: 3 }));
    expect(await row('Dropbox')).toHaveAttribute('aria-selected', 'true');
  });

  it('edits with Ctrl+E and goes back to details (US-07 AC 1, AC 7)', async () => {
    const { calls, user } = setup();
    await user.click(await row('GitHub'));
    await screen.findByTestId('detail-title');
    await user.keyboard('{Control>}e{/Control}');
    const title = await screen.findByTestId('form-title');
    await user.clear(title);
    await user.type(title, 'GitHub (work)');
    await user.click(screen.getByTestId('form-save'));
    await waitFor(() => expect(screen.getByTestId('panel')).toHaveAttribute('data-mode', 'detail'));
    expect(calls.find((c) => c.cmd === 'update_entry')?.args).toMatchObject({
      id: 'e0001',
      entry: { title: 'GitHub (work)', password: { kind: 'unchanged' } },
    });
  });

  it('does not write when an edit changed nothing (US-07 AC 8)', async () => {
    const { calls, user } = setup();
    await user.click(await row('GitHub'));
    await user.click(await screen.findByTestId('detail-edit'));
    await user.click(await screen.findByTestId('form-save'));
    await waitFor(() => expect(screen.getByTestId('panel')).toHaveAttribute('data-mode', 'detail'));
    expect(calls.some((c) => c.cmd === 'update_entry')).toBe(false);
  });

  it('deletes with an Undo toast (US-08 AC 2, AC 3)', async () => {
    const { calls, user } = setup();
    await user.click(await row('GitHub'));
    await user.click(await screen.findByTestId('detail-delete'));
    const toast = await screen.findByTestId('toast');
    expect(toast).toHaveTextContent('Entry deleted');
    await waitFor(() => expect(screen.getAllByTestId('entry-row')).toHaveLength(1));
    expect(screen.queryByTestId('panel')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('toast-undo'));
    await waitFor(() => expect(screen.getAllByTestId('entry-row')).toHaveLength(2));
    expect(calls.find((c) => c.cmd === 'undo_delete')?.args).toEqual({ id: 'e0001' });
  });

  it('deletes from the right-click menu (US-08 AC 1)', async () => {
    const { calls, user } = setup();
    await user.pointer({ keys: '[MouseRight]', target: await row('Netflix') });
    await user.click(within(screen.getByTestId('context-menu')).getByTestId('menu-delete'));
    await waitFor(() => expect(calls.find((c) => c.cmd === 'delete_entry')?.args).toEqual({ id: 'e0002' }));
    expect(screen.queryByTestId('context-menu')).not.toBeInTheDocument();
  });

  it('copies and edits from the right-click menu', async () => {
    const { calls, user } = setup();
    await user.pointer({ keys: '[MouseRight]', target: await row('Netflix') });
    await user.click(screen.getByTestId('menu-copy-username'));
    await waitFor(() => expect(calls.find((c) => c.cmd === 'copy_username')?.args).toEqual({ id: 'e0002' }));
    await user.pointer({ keys: '[MouseRight]', target: await row('Netflix') });
    await user.click(screen.getByTestId('menu-edit'));
    expect(await screen.findByTestId('form-title')).toHaveValue('Netflix');
  });

  it('copies the password with Ctrl+C and drops the toast when Rust clears it (US-09)', async () => {
    const { calls, user } = setup();
    await user.click(await row('GitHub'));
    screen.getByTestId('entry-list').focus();
    await user.keyboard('{Control>}c{/Control}');
    expect(await screen.findByTestId('toast')).toHaveTextContent('Password copied — clears in 30s');
    expect(calls.find((c) => c.cmd === 'copy_password')?.args).toEqual({ id: 'e0001' });
    await emit('clipboard-cleared');
    await waitFor(() => expect(screen.queryByTestId('toast')).not.toBeInTheDocument());
  });

  it('says when there is nothing to copy', async () => {
    const { user } = setup({ handlers: { copy_username: fail('NothingToCopy', 'There is nothing to copy') } });
    await user.click(await row('GitHub'));
    screen.getByTestId('entry-list').focus();
    await user.keyboard('{Control>}b{/Control}');
    expect(await screen.findByTestId('toast')).toHaveTextContent('This entry has no username');
  });

  it('shows "Saving…" only when a save takes longer than 300 ms (US-17)', async () => {
    let finish!: () => void;
    const { user } = setup({
      handlers: {
        delete_entry: () =>
          new Promise((resolve) => (finish = () => resolve({ overview: OVERVIEW, id: null }))),
      },
    });
    await user.click(await row('GitHub'));
    await user.click(await screen.findByTestId('detail-delete'));
    const state = screen.getByTestId('statusbar-save-state');
    expect(state).toHaveAttribute('data-state', 'saved');
    await waitFor(() => expect(state).toHaveAttribute('data-state', 'saving'), { timeout: 1000 });
    expect(state).toHaveTextContent('Saving…');
    finish();
    await waitFor(() => expect(state).toHaveAttribute('data-state', 'saved'));
  });

  it('opens the conflict dialog and overwrites (US-17 AC 6)', async () => {
    const conflict: VaultOverview = {
      ...OVERVIEW,
      saveState: 'notSaved',
      saveProblem: { kind: 'conflict', message: 'This vault was changed outside FevLock', canSaveHere: true },
    };
    const { calls, props, user } = setup({ overview: conflict, handlers: { force_save: () => OVERVIEW } });
    expect(await screen.findByTestId('conflict-dialog')).toBeVisible();
    expect(screen.getByTestId('statusbar-save-state')).toHaveTextContent('⚠ Not saved');
    await user.click(screen.getByTestId('conflict-overwrite'));
    await waitFor(() => expect(screen.queryByTestId('conflict-dialog')).not.toBeInTheDocument());
    expect(calls.some((c) => c.cmd === 'force_save')).toBe(true);
    expect(props.onoverview).toHaveBeenCalledWith(OVERVIEW);
  });

  it('Cancel in the conflict dialog writes nothing (US-17 AC 6)', async () => {
    const conflict: VaultOverview = {
      ...OVERVIEW,
      saveState: 'notSaved',
      saveProblem: { kind: 'conflict', message: 'This vault was changed outside FevLock', canSaveHere: true },
    };
    const { calls, user } = setup({ overview: conflict });
    await user.click(await screen.findByTestId('conflict-cancel'));
    expect(calls.some((c) => ['force_save', 'save_copy_as'].includes(c.cmd))).toBe(false);
    expect(screen.getByTestId('save-banner')).toHaveAttribute('data-kind', 'conflict');
  });

  it('Save it again… saves to the picked file and closes the banner (US-18 AC 11, 12)', async () => {
    const missing: VaultOverview = {
      ...OVERVIEW,
      saveState: 'notSaved',
      saveProblem: { kind: 'missing', message: 'The vault file was moved or deleted', canSaveHere: false },
    };
    const { calls, props, user } = setup({ overview: missing, handlers: { save_again_as: () => OVERVIEW } });
    await user.click(await screen.findByTestId('save-banner-save-again'));
    await waitFor(() => expect(props.onoverview).toHaveBeenCalledWith(OVERVIEW));
    expect(calls.some((c) => c.cmd === 'force_save')).toBe(false);
  });

  it('a cancelled Save it again… keeps the banner and Not saved (US-18 AC 14)', async () => {
    const missing: VaultOverview = {
      ...OVERVIEW,
      saveState: 'notSaved',
      saveProblem: { kind: 'missing', message: 'The vault file was moved or deleted', canSaveHere: false },
    };
    const { calls, props, user } = setup({ overview: missing, handlers: { save_again_as: () => null } });
    await user.click(await screen.findByTestId('save-banner-save-again'));
    await waitFor(() => expect(calls.some((c) => c.cmd === 'save_again_as')).toBe(true));
    expect(props.onoverview).not.toHaveBeenCalled();
    expect(screen.getByTestId('save-banner')).toHaveAttribute('data-kind', 'missing');
    expect(screen.getByTestId('statusbar-save-state')).toHaveTextContent('⚠ Not saved');
    expect(screen.getByTestId('save-banner-save-again')).toBeEnabled();
  });

  it('checks for an outside change when the window gets focus (US-17 AC 7)', async () => {
    const { calls, user } = setup({ handlers: { check_external_change: () => true, reload_vault: () => OVERVIEW } });
    await screen.findAllByTestId('entry-row');
    window.dispatchEvent(new FocusEvent('focus'));
    await user.click(await screen.findByTestId('external-change-reload'));
    await waitFor(() => expect(screen.queryByTestId('external-change-banner')).not.toBeInTheDocument());
    expect(calls.some((c) => c.cmd === 'reload_vault')).toBe(true);
  });

  it('checks for an outside change when the page is shown again: Android fires no focus (US-17 AC 7)', async () => {
    const { calls } = setup({ handlers: { check_external_change: () => true } });
    await screen.findAllByTestId('entry-row');
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    try {
      visibility.mockReturnValue('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      expect(calls.some((c) => c.cmd === 'check_external_change')).toBe(false);

      visibility.mockReturnValue('visible');
      document.dispatchEvent(new Event('visibilitychange'));
      expect(await screen.findByTestId('external-change-banner')).toBeInTheDocument();
      expect(calls.filter((c) => c.cmd === 'check_external_change')).toHaveLength(1);
    } finally {
      visibility.mockRestore();
    }
  });
});

describe('MainShell keyboard (US-14 AC 5)', () => {
  it('Tab reaches every control in order: sidebar, search, list, panel', async () => {
    const { user } = setup({ groups: [{ id: 'g1', name: 'General' }, { id: 'g2', name: 'Work' }] });
    await user.click(await row('GitHub'));
    await screen.findByTestId('detail-title');
    (document.activeElement as HTMLElement | null)?.blur();
    const order: string[] = [];
    for (let i = 0; i < 8; i++) {
      await user.tab();
      const el = document.activeElement as HTMLElement | null;
      order.push(el?.dataset.testid ?? el?.tagName ?? '');
    }
    // The views are one Tab stop (the active one); the arrows move between them.
    expect(order).toEqual([
      'sidebar-all',
      'sidebar-new-group',
      'sidebar-new-entry',
      'sidebar-lock',
      'search-input',
      'entry-list',
      'detail-favorite',
      'detail-edit',
    ]);
  });

  it('↑/↓, Home and End move between the views in the sidebar and show them', async () => {
    const { calls, user } = setup({ groups: [{ id: 'g1', name: 'General' }, { id: 'g2', name: 'Work' }] });
    await screen.findAllByTestId('entry-row');
    screen.getByTestId('sidebar-all').focus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByTestId('sidebar-favorites')).toHaveFocus();
    expect(screen.getByTestId('sidebar-favorites')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByTestId('list-title')).toHaveTextContent('Favorites');
    await user.keyboard('{End}');
    const work = screen.getAllByTestId('sidebar-group')[1];
    expect(work).toHaveFocus();
    expect(work).toHaveAttribute('aria-current', 'page');
    expect(work).toHaveAttribute('tabindex', '0');
    expect(screen.getByTestId('sidebar-all')).toHaveAttribute('tabindex', '-1');
    await user.keyboard('{ArrowDown}');
    expect(work).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(screen.getAllByTestId('sidebar-group')[0]).toHaveFocus();
    await user.keyboard('{Home}');
    expect(screen.getByTestId('sidebar-all')).toHaveFocus();
    const views = calls.filter((c) => c.cmd === 'list_entries').map((c) => c.args.view);
    expect(views).toEqual([
      { kind: 'all' },
      { kind: 'favorites' },
      { kind: 'group', id: 'g2' },
      { kind: 'group', id: 'g1' },
      { kind: 'all' },
    ]);
  });
});

describe('MainShell sidebar highlight (US-15 "Sidebar")', () => {
  const indicator = () => screen.getByTestId('sidebar-indicator');

  it('follows the active item: All entries, Favorites, a group', async () => {
    const { user } = setup({ groups: [{ id: 'g1', name: 'General' }, { id: 'g2', name: 'Work' }] });
    await waitFor(() => expect(indicator()).toHaveAttribute('data-for', 'sidebar-all'));
    await user.click(screen.getByTestId('sidebar-favorites'));
    await waitFor(() => expect(indicator()).toHaveAttribute('data-for', 'sidebar-favorites'));
    await user.click(screen.getAllByTestId('sidebar-group')[1]);
    await waitFor(() => expect(indicator()).toHaveAttribute('data-for', 'g2'));
  });

  it('hides while the active group is being renamed, and comes back', async () => {
    const { user } = setup({ groups: [{ id: 'g1', name: 'General' }, { id: 'g2', name: 'Work' }] });
    const work = screen.getAllByTestId('sidebar-group')[1];
    await user.click(work);
    await waitFor(() => expect(indicator()).toHaveAttribute('data-for', 'g2'));
    await user.dblClick(work);
    await waitFor(() => expect(screen.queryByTestId('sidebar-indicator')).not.toBeInTheDocument());
    await user.keyboard('{Escape}');
    await waitFor(() => expect(indicator()).toHaveAttribute('data-for', 'g2'));
  });
});

describe('MainShell search (US-11)', () => {
  const titles = () => screen.queryAllByTestId('entry-title').map((t) => t.textContent);

  it('filters as I type and highlights the match (AC 2, AC 4)', async () => {
    const { calls, user } = setup();
    await screen.findAllByTestId('entry-row');
    await user.type(screen.getByTestId('search-input'), 'FLI');
    await waitFor(() => expect(titles()).toEqual(['Netflix']));
    expect(screen.getByTestId('list-title')).toHaveTextContent('Results');
    expect(screen.getByTestId('list-count')).toHaveTextContent('1');
    expect(screen.getByTestId('entry-title').querySelector('mark')).toHaveTextContent('fli');
    const queries = calls.filter((c) => c.cmd === 'search_entries').map((c) => c.args.query);
    expect(queries).toEqual(['F', 'FL', 'FLI']);
  });

  it('searches all entries from any view, and Esc brings the view back (AC 3, AC 6)', async () => {
    // Every view lists nothing here; search still looks at all entries.
    const { user } = setup({ handlers: { list_entries: () => [] } });
    await user.click(screen.getByTestId('sidebar-favorites'));
    expect(await screen.findByTestId('list-empty')).toBeInTheDocument();
    const input = screen.getByTestId('search-input');
    await user.type(input, 'git');
    await waitFor(() => expect(titles()).toEqual(['GitHub']));
    await user.keyboard('{Escape}');
    expect(input).toHaveValue('');
    expect(screen.getByTestId('list-title')).toHaveTextContent('Favorites');
    expect(await screen.findByTestId('list-empty')).toBeInTheDocument();
  });

  it('Esc in the field clears only the search; the open panel stays', async () => {
    const { user } = setup();
    await user.click(await row('GitHub'));
    await screen.findByTestId('detail-title');
    await user.type(screen.getByTestId('search-input'), 'git');
    await waitFor(() => expect(titles()).toEqual(['GitHub']));
    await user.keyboard('{Escape}');
    expect(screen.getByTestId('search-input')).toHaveValue('');
    expect(screen.getByTestId('panel')).toBeInTheDocument();
    // With the field empty, Esc does what it does elsewhere: close the panel.
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('panel')).not.toBeInTheDocument());
  });

  it('× clears the search', async () => {
    const { user } = setup();
    await screen.findAllByTestId('entry-row');
    await user.type(screen.getByTestId('search-input'), 'git');
    await waitFor(() => expect(titles()).toEqual(['GitHub']));
    await user.click(screen.getByTestId('search-clear'));
    await waitFor(() => expect(titles()).toEqual(['GitHub', 'Netflix']));
    expect(screen.getByTestId('search-input')).toHaveFocus();
  });

  it('says when nothing matches (AC 5)', async () => {
    const { user } = setup();
    await screen.findAllByTestId('entry-row');
    await user.type(screen.getByTestId('search-input'), 'zzz');
    expect(await screen.findByTestId('search-empty')).toHaveTextContent("No entries match 'zzz'");
  });

  it('Ctrl+F focuses the field and selects its text (AC 1)', async () => {
    const { user } = setup();
    await user.click(await row('GitHub'));
    await user.keyboard('{Control>}f{/Control}');
    const input = screen.getByTestId('search-input') as HTMLInputElement;
    expect(input).toHaveFocus();
    await user.keyboard('net');
    await waitFor(() => expect(titles()).toEqual(['Netflix']));
    await user.click(await row('Netflix'));
    await user.keyboard('{Control>}f{/Control}');
    expect(input).toHaveFocus();
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 3]);
  });

  it('↓ in the field moves to the first result (AC 9)', async () => {
    const { user } = setup();
    await screen.findAllByTestId('entry-row');
    await user.type(screen.getByTestId('search-input'), 'e');
    await waitFor(() => expect(titles()).toEqual(['Netflix']));
    await user.keyboard('{ArrowDown}');
    expect(screen.getByTestId('entry-list')).toHaveFocus();
    expect(await row('Netflix')).toHaveAttribute('aria-selected', 'true');
  });

  it('never shows results for an older query over a newer one (AC 10)', async () => {
    let releaseFirst: () => void = () => {};
    const entries = [summary(1, { title: 'GitHub' }), summary(2, { title: 'Gmail' })];
    const { user } = setup({
      entries,
      handlers: {
        search_entries: ({ query }) =>
          query === 'g'
            ? new Promise((resolve) => (releaseFirst = () => resolve(searchIn(entries, 'g'))))
            : searchIn(entries, query as string),
      },
    });
    await screen.findAllByTestId('entry-row');
    await user.type(screen.getByTestId('search-input'), 'gi');
    await waitFor(() => expect(titles()).toEqual(['GitHub']));
    releaseFirst();
    await new Promise((r) => setTimeout(r, 0));
    expect(titles()).toEqual(['GitHub']);
    expect(screen.getByTestId('list-count')).toHaveTextContent('1');
  });

  it('runs the search again after a delete', async () => {
    const { calls, user } = setup();
    await screen.findAllByTestId('entry-row');
    await user.type(screen.getByTestId('search-input'), 't');
    await waitFor(() => expect(titles()).toEqual(['GitHub', 'Netflix']));
    await user.pointer({ keys: '[MouseRight]', target: await row('Netflix') });
    await user.click(within(screen.getByTestId('context-menu')).getByTestId('menu-delete'));
    await waitFor(() => expect(titles()).toEqual(['GitHub']));
    expect(calls.filter((c) => c.cmd === 'search_entries').at(-1)?.args).toEqual({ query: 't' });
    expect(screen.getByTestId('list-title')).toHaveTextContent('Results');
  });

  it('adding an entry clears the search so the new entry shows', async () => {
    const { user } = setup();
    await screen.findAllByTestId('entry-row');
    await user.type(screen.getByTestId('search-input'), 'git');
    await waitFor(() => expect(titles()).toEqual(['GitHub']));
    await user.keyboard('{Control>}n{/Control}');
    await user.type(await screen.findByTestId('form-title'), 'Dropbox');
    await user.click(screen.getByTestId('form-save'));
    expect(await row('Dropbox')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('search-input')).toHaveValue('');
    expect(screen.getByTestId('list-title')).toHaveTextContent('All entries');
  });

  it('a sidebar click ends the search', async () => {
    const { user } = setup();
    await screen.findAllByTestId('entry-row');
    await user.type(screen.getByTestId('search-input'), 'git');
    await waitFor(() => expect(titles()).toEqual(['GitHub']));
    await user.click(screen.getByTestId('sidebar-group'));
    expect(screen.getByTestId('search-input')).toHaveValue('');
    expect(screen.getByTestId('list-title')).toHaveTextContent('General');
  });
});

describe('MainShell favorites (US-13)', () => {
  const heartOf = async (title: string) => within(await row(title)).getByTestId('entry-favorite');

  it('the row heart saves at once and updates the count (AC 1, AC 4)', async () => {
    const { calls, props, user } = setup();
    await user.click(await heartOf('Netflix'));
    expect(await heartOf('Netflix')).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(props.onoverview).toHaveBeenCalledWith(expect.objectContaining({ favoriteCount: 1 })));
    expect(calls.find((c) => c.cmd === 'set_favorite')?.args).toEqual({ id: 'e0002', favorite: true });
    expect(screen.queryByTestId('panel')).not.toBeInTheDocument();
  });

  it('shows the favorite count in the sidebar', () => {
    setup({ overview: { ...OVERVIEW, favoriteCount: 7 } });
    expect(screen.getByTestId('sidebar-favorites-count')).toHaveTextContent('7');
  });

  it('the details heart and the list heart stay in step', async () => {
    const { user } = setup();
    await user.click(await row('GitHub'));
    await user.click(await screen.findByTestId('detail-favorite'));
    expect(screen.getByTestId('detail-favorite')).toHaveAttribute('aria-pressed', 'true');
    expect(await heartOf('GitHub')).toHaveAttribute('aria-pressed', 'true');
  });

  it('in Favorites, a removed favorite leaves the list and the panel stays (AC 3, AC 5)', async () => {
    const { user } = setup({
      entries: [summary(1, { title: 'GitHub', favorite: true }), summary(2, { title: 'Netflix', favorite: true }), summary(3, { title: 'Zoom' })],
    });
    await user.click(screen.getByTestId('sidebar-favorites'));
    await waitFor(() => expect(screen.getAllByTestId('entry-row')).toHaveLength(2));
    await user.click(await row('GitHub'));
    await user.click(await screen.findByTestId('detail-favorite'));
    await waitFor(() => expect(screen.getAllByTestId('entry-row')).toHaveLength(1));
    expect(screen.getByTestId('detail-title')).toHaveTextContent('GitHub');
    expect(screen.getByTestId('detail-favorite')).toHaveAttribute('aria-pressed', 'false');
    // A second click brings it back.
    await user.click(screen.getByTestId('detail-favorite'));
    expect(screen.getByTestId('detail-favorite')).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(screen.getAllByTestId('entry-row')).toHaveLength(2));
  });

  it('sets favorite from the right-click menu', async () => {
    const { calls, user } = setup({ entries: [summary(1, { title: 'GitHub', favorite: true })] });
    await user.pointer({ keys: '[MouseRight]', target: await row('GitHub') });
    const item = within(screen.getByTestId('context-menu')).getByTestId('menu-favorite');
    expect(item).toHaveTextContent('Remove from favorites');
    await user.click(item);
    await waitFor(() => expect(calls.find((c) => c.cmd === 'set_favorite')?.args).toEqual({ id: 'e0001', favorite: false }));
  });

  it('changes the heart back and says why when saving fails', async () => {
    const { user } = setup({ handlers: { set_favorite: fail('EntryNotFound', 'This entry no longer exists') } });
    await user.click(await heartOf('GitHub'));
    expect(await screen.findByTestId('toast')).toHaveTextContent('This entry no longer exists');
    await waitFor(async () => expect(await heartOf('GitHub')).toHaveAttribute('aria-pressed', 'false'));
  });

  it('sends quick clicks one after another, so the last one wins', async () => {
    const pending: (() => void)[] = [];
    const sent: boolean[] = [];
    const { user } = setup({
      handlers: {
        set_favorite: ({ favorite }) => {
          sent.push(favorite as boolean);
          return new Promise((resolve) => pending.push(() => resolve({ overview: OVERVIEW, id: null })));
        },
      },
    });
    await user.click(await heartOf('GitHub'));
    await user.click(await heartOf('GitHub'));
    expect(await heartOf('GitHub')).toHaveAttribute('aria-pressed', 'false');
    expect(sent).toEqual([true]);
    pending[0]();
    await waitFor(() => expect(sent).toEqual([true, false]));
  });
});

describe('MainShell groups (US-12)', () => {
  const GROUPS = [
    { id: 'g1', name: 'General' },
    { id: 'g2', name: 'Work' },
    { id: 'g3', name: 'Empty' },
  ];
  const ENTRIES = [summary(1, { title: 'GitHub', groupId: 'g2' }), summary(2, { title: 'Jira', groupId: 'g2' }), summary(3, { title: 'Netflix' })];
  const group = (name: string) => screen.getAllByTestId('sidebar-group').find((b) => b.textContent?.includes(name))!;
  const titles = () => screen.queryAllByTestId('entry-title').map((t) => t.textContent);

  it('a new group is saved and selected (AC 3)', async () => {
    const { calls, user } = setup({ groups: GROUPS, entries: ENTRIES, live: true });
    await user.click(screen.getByTestId('sidebar-new-group'));
    await user.keyboard('Banking{Enter}');
    await waitFor(() => expect(screen.getByTestId('list-title')).toHaveTextContent('Banking'));
    expect(calls.find((c) => c.cmd === 'add_group')?.args).toEqual({ name: 'Banking' });
    expect(group('Banking')).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByTestId('list-empty')).toBeInTheDocument();
  });

  it('shows the rule Rust broke under the field', async () => {
    const { user } = setup({
      groups: GROUPS,
      handlers: { add_group: fail('GroupNameTaken', 'A group with this name already exists') },
    });
    await user.click(screen.getByTestId('sidebar-new-group'));
    await user.keyboard('work{Enter}');
    expect(await screen.findByTestId('group-name-error')).toHaveTextContent('A group with this name already exists');
  });

  it('renames from the right-click menu; the list title follows (AC 4)', async () => {
    const { calls, user } = setup({ groups: GROUPS, entries: ENTRIES, live: true });
    await user.click(group('Work'));
    await user.pointer({ keys: '[MouseRight]', target: group('Work') });
    await user.click(within(screen.getByTestId('context-menu')).getByTestId('menu-rename-group'));
    const input = screen.getByTestId('group-name-input');
    await user.clear(input);
    await user.keyboard('Job{Enter}');
    await waitFor(() => expect(screen.getByTestId('list-title')).toHaveTextContent('Job'));
    expect(calls.find((c) => c.cmd === 'rename_group')?.args).toEqual({ id: 'g2', name: 'Job' });
  });

  it('the default group can be renamed but not deleted (AC 6)', async () => {
    const { calls, user } = setup({ groups: GROUPS, entries: ENTRIES });
    await user.pointer({ keys: '[MouseRight]', target: group('General') });
    const menu = screen.getByTestId('context-menu');
    expect(within(menu).getByTestId('menu-rename-group')).not.toHaveAttribute('aria-disabled');
    const del = within(menu).getByTestId('menu-delete-group');
    expect(del).toHaveAttribute('aria-disabled', 'true');
    expect(del).toHaveTextContent("The default group can't be deleted");
    await user.click(del);
    expect(screen.getByTestId('context-menu')).toBeInTheDocument();
    expect(calls.some((c) => c.cmd === 'delete_group')).toBe(false);
  });

  it('an empty group is deleted without asking', async () => {
    const { calls, user } = setup({ groups: GROUPS, entries: ENTRIES, live: true });
    await user.pointer({ keys: '[MouseRight]', target: group('Empty') });
    await user.click(within(screen.getByTestId('context-menu')).getByTestId('menu-delete-group'));
    await waitFor(() => expect(calls.find((c) => c.cmd === 'delete_group')?.args).toEqual({ id: 'g3' }));
    expect(screen.queryByTestId('delete-group-dialog')).not.toBeInTheDocument();
    expect(await screen.findByTestId('toast')).toHaveTextContent('Group deleted');
    await waitFor(() => expect(screen.getAllByTestId('sidebar-group')).toHaveLength(2));
  });

  it('a group with entries asks first; Cancel deletes nothing (AC 5)', async () => {
    const { calls, user } = setup({ groups: GROUPS, entries: ENTRIES });
    await user.pointer({ keys: '[MouseRight]', target: group('Work') });
    await user.click(within(screen.getByTestId('context-menu')).getByTestId('menu-delete-group'));
    const dialog = await screen.findByTestId('delete-group-dialog');
    expect(dialog).toHaveTextContent('Delete "Work"?');
    expect(dialog).toHaveTextContent('Its 2 entries move to General. No entries are deleted.');
    await user.click(screen.getByTestId('delete-group-cancel'));
    expect(screen.queryByTestId('delete-group-dialog')).not.toBeInTheDocument();
    expect(calls.some((c) => c.cmd === 'delete_group')).toBe(false);
  });

  describe('dragging a row onto a group (AC 9)', () => {
    /** jsdom has no layout: say which element is under the pointer. */
    const pointAt = (element: Element) =>
      Object.defineProperty(document, 'elementFromPoint', { value: () => element, configurable: true });
    afterEach(() => Reflect.deleteProperty(document, 'elementFromPoint'));

    it('moves the entry, highlights the group and says where it went', async () => {
      const { calls, user } = setup({ groups: GROUPS, entries: ENTRIES, live: true });
      await user.click(group('Work'));
      await waitFor(() => expect(titles()).toEqual(['GitHub', 'Jira']));
      pointAt(group('General'));
      await fireEvent.mouseDown(await row('Jira'), { button: 0, clientX: 10, clientY: 10 });
      await fireEvent.mouseMove(window, { clientX: 100, clientY: 200 });
      expect(screen.getByTestId('drag-label')).toHaveTextContent('Jira');
      expect(group('General')).toHaveClass('drop-target');
      expect(group('Work')).not.toHaveClass('drop-target');
      await fireEvent.mouseUp(window, { clientX: 100, clientY: 200 });
      expect(screen.queryByTestId('drag-label')).not.toBeInTheDocument();
      await waitFor(() => expect(calls.find((c) => c.cmd === 'move_entry')?.args).toEqual({ id: 'e0002', groupId: 'g1' }));
      // It leaves the Work view; the counts follow.
      await waitFor(() => expect(titles()).toEqual(['GitHub']));
      expect(group('General')).toHaveTextContent('2');
      expect(await screen.findByTestId('toast')).toHaveTextContent('Moved to General');
    });

    it('not while the same entry is open in the edit form', async () => {
      const { calls, user } = setup({ groups: GROUPS, entries: ENTRIES });
      await user.click(await row('Netflix'));
      await user.click(await screen.findByTestId('detail-edit'));
      await screen.findByTestId('entry-form');
      pointAt(group('Work'));
      await fireEvent.mouseDown(await row('Netflix'), { button: 0, clientX: 10, clientY: 10 });
      await fireEvent.mouseMove(window, { clientX: 100, clientY: 200 });
      await fireEvent.mouseUp(window, { clientX: 100, clientY: 200 });
      expect(await screen.findByTestId('toast')).toHaveTextContent('Save or cancel the edit first');
      expect(calls.some((c) => c.cmd === 'move_entry')).toBe(false);
    });
  });

  it('deleting the group on screen shows the default group with the moved entries (AC 5)', async () => {
    const { calls, user } = setup({ groups: GROUPS, entries: ENTRIES, live: true });
    await user.click(group('Work'));
    await waitFor(() => expect(titles()).toEqual(['GitHub', 'Jira']));
    await user.click(await row('Jira'));
    await screen.findByTestId('detail-title');
    await user.pointer({ keys: '[MouseRight]', target: group('Work') });
    await user.click(within(screen.getByTestId('context-menu')).getByTestId('menu-delete-group'));
    await user.click(await screen.findByTestId('delete-group-confirm'));
    await waitFor(() => expect(screen.getByTestId('list-title')).toHaveTextContent('General'));
    await waitFor(() => expect(titles()).toEqual(['GitHub', 'Jira', 'Netflix']));
    expect(calls.find((c) => c.cmd === 'delete_group')?.args).toEqual({ id: 'g2' });
    expect(group('General')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByTestId('toast')).toHaveTextContent('Group deleted. 2 entries moved to General');
    // The selected entry is still selected and open.
    expect(await row('Jira')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('detail-title')).toHaveTextContent('Jira');
  });
});
