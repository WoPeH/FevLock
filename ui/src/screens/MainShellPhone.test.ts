// The phone layout of the main view (US-16): the same MainShell on Android.
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import MainShell from './MainShell.svelte';
import { OVERVIEW, detailOf, fakeBackend, summary } from '../test/ipc';
import { BACK_EVENT, type EntrySummary, type GroupInfo, type SearchHit, type VaultOverview, type View } from '../lib/api';

vi.mock('../lib/platform', () => ({ isAndroid: true, kdfBenchEnabled: false }));

function setup(options: { storedOnlyHere?: boolean; backup?: 'saved' | 'cancelled' | 'error' } = {}) {
  let entries: EntrySummary[] = [
    summary(1, { title: 'GitHub' }),
    summary(2, { title: 'Netflix', favorite: true }),
    summary(3, { title: 'Bank', groupId: 'g2' }),
  ];
  const groups = [
    { id: 'g1', name: 'General' },
    { id: 'g2', name: 'Money' },
  ];
  const overview: VaultOverview = {
    ...OVERVIEW,
    entryCount: entries.length,
    favoriteCount: 1,
    groups: groups.map(
      (g, i): GroupInfo => ({ ...g, entryCount: entries.filter((e) => e.groupId === g.id).length, isDefault: i === 0 }),
    ),
    storedOnlyHere: options.storedOnlyHere ?? false,
  };
  const calls = fakeBackend(
    {
      list_entries: ({ view }) => {
        const v = view as View;
        return v.kind === 'favorites'
          ? entries.filter((e) => e.favorite)
          : v.kind === 'group'
            ? entries.filter((e) => e.groupId === v.id)
            : entries;
      },
      search_entries: ({ query }): SearchHit[] =>
        entries
          .filter((e) => e.title.toLowerCase().includes(String(query).toLowerCase()))
          .map((e) => ({ ...e, titleRanges: [], usernameRanges: [] })),
      entry_detail: ({ id }) => detailOf(entries.find((e) => e.id === id)!),
      copy_password: () => null,
      copy_username: () => null,
      generate_password: () => 'Gen-erated-Pass-42',
      save_backup_copy: () => {
        if (options.backup === 'error') throw { code: 'SaveFailed', message: 'Could not save the copy: no space left' };
        return options.backup === 'cancelled' ? null : { ...overview, storedOnlyHere: false };
      },
      dismiss_stored_only_here: () => ({ ...overview, storedOnlyHere: false }),
      delete_entry: ({ id }) => {
        entries = entries.filter((e) => e.id !== id);
        return { overview: { ...overview, entryCount: entries.length }, id: null };
      },
    },
    { events: true },
  );
  const props = { overview, onlock: vi.fn(), onoverview: vi.fn() };
  render(MainShell, { props });
  return { calls, props, user: userEvent.setup() };
}

const row = async (title: string) =>
  (await screen.findAllByTestId('entry-row')).find((r) => within(r).getByTestId('entry-title').textContent === title)!;

/** The system back gesture while a layer is open: MainActivity sends `fevlock-back`. */
async function systemBack() {
  window.dispatchEvent(new Event(BACK_EVENT));
  await new Promise((resolve) => setTimeout(resolve, 20));
}

/** What the page last told MainActivity: is a layer open that back should close? */
const backLayers = (calls: { cmd: string; args: Record<string, unknown> }[]) =>
  calls.filter((c) => c.cmd === 'set_back_layers').at(-1)?.args.open;

describe('Phone layout (US-16)', () => {
  it('shows the list with search on top, a bottom bar, + and Lock in the app bar (AC 1, 4, 8)', async () => {
    const { props, user } = setup();
    expect(await screen.findAllByTestId('entry-row')).toHaveLength(3);
    expect(screen.getByTestId('screen-main')).toHaveAttribute('data-layout', 'phone');
    expect(screen.getByTestId('search-input')).toBeInTheDocument();
    expect(screen.getByTestId('nav-all')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByTestId('fab-new-entry')).toBeInTheDocument();
    // No desktop sidebar or status bar.
    expect(screen.queryByTestId('sidebar-all')).toBeNull();
    expect(screen.queryByTestId('statusbar-save-state')).toBeNull();
    await user.click(screen.getByTestId('appbar-lock'));
    expect(props.onlock).toHaveBeenCalled();
  });

  it('switches between All and Favorites in the bottom bar', async () => {
    const { calls, user } = setup();
    await screen.findAllByTestId('entry-row');
    await user.click(screen.getByTestId('nav-favorites'));
    expect(screen.getByTestId('list-title')).toHaveTextContent('Favorites');
    expect(screen.getByTestId('nav-favorites')).toHaveAttribute('aria-current', 'page');
    await waitFor(() => expect(screen.getAllByTestId('entry-row')).toHaveLength(1));
    const views = calls.filter((c) => c.cmd === 'list_entries').map((c) => c.args.view);
    expect(views).toEqual([{ kind: 'all' }, { kind: 'favorites' }]);
  });

  it('Groups lists the groups; a group opens its entries and back returns (AC 2)', async () => {
    const { user } = setup();
    await screen.findAllByTestId('entry-row');
    await user.click(screen.getByTestId('nav-groups'));
    expect(screen.getByTestId('list-title')).toHaveTextContent('Groups');
    const groups = within(screen.getByTestId('groups-screen')).getAllByTestId('sidebar-group');
    expect(groups.map((g) => g.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['General 2', 'Money 1']);
    expect(screen.queryByTestId('fab-new-entry')).toBeNull();

    await user.click(groups[1]);
    expect(screen.getByTestId('list-title')).toHaveTextContent('Money');
    expect(await row('Bank')).toBeInTheDocument();
    expect(screen.getByTestId('nav-groups')).toHaveAttribute('aria-current', 'page');

    await systemBack();
    expect(screen.getByTestId('groups-screen')).toBeInTheDocument();
    await user.click(within(screen.getByTestId('groups-screen')).getAllByTestId('sidebar-group')[1]);
    await user.click(screen.getByTestId('appbar-back'));
    await waitFor(() => expect(screen.getByTestId('groups-screen')).toBeInTheDocument());
  });

  it('a tap opens the details screen; back closes it (AC 3)', async () => {
    const { user } = setup();
    await user.click(await row('Netflix'));
    expect(await screen.findByTestId('detail-title')).toHaveTextContent('Netflix');
    expect(screen.getByTestId('panel')).toHaveAttribute('data-mode', 'detail');
    expect(screen.queryByTestId('detail-close')).toBeNull();

    await systemBack();
    await waitFor(() => expect(screen.queryByTestId('panel')).toBeNull());
    expect(screen.getByTestId('list-title')).toHaveTextContent('All entries');

    await user.click(await row('GitHub'));
    await user.click(await screen.findByTestId('detail-back'));
    await waitFor(() => expect(screen.queryByTestId('panel')).toBeNull());
  });

  it('has large copy buttons on the details screen', async () => {
    const { calls, user } = setup();
    await user.click(await row('GitHub'));
    await user.click(await screen.findByTestId('detail-copy-password-large'));
    await user.click(screen.getByTestId('detail-copy-username-large'));
    const id = (await row('GitHub')).dataset.entryId;
    expect(calls.filter((c) => c.cmd.startsWith('copy_'))).toEqual([
      { cmd: 'copy_password', args: { id } },
      { cmd: 'copy_username', args: { id } },
    ]);
  });

  it('+ opens the add form full screen; back cancels it (AC 4)', async () => {
    const { user } = setup();
    await screen.findAllByTestId('entry-row');
    await user.click(screen.getByTestId('fab-new-entry'));
    expect(await screen.findByTestId('entry-form')).toHaveAttribute('data-mode', 'add');
    expect(screen.getByTestId('panel')).toHaveAttribute('data-mode', 'add');
    await systemBack();
    await waitFor(() => expect(screen.queryByTestId('entry-form')).toBeNull());
  });

  it('tells Android while a layer is open, so back comes to the page only then (AC 3, AC 15)', async () => {
    const { calls, user } = setup();
    await screen.findAllByTestId('entry-row');
    await waitFor(() => expect(backLayers(calls)).toBe(false));
    await user.click(await row('GitHub'));
    await waitFor(() => expect(backLayers(calls)).toBe(true));
    await systemBack();
    await waitFor(() => expect(screen.queryByTestId('entry-detail')).toBeNull());
    await waitFor(() => expect(backLayers(calls)).toBe(false));
  });

  it('back closes the generator, then the form, then the details: one layer each time', async () => {
    const { user } = setup();
    await user.click(await row('GitHub'));
    await user.click(await screen.findByTestId('detail-edit'));
    await user.click(await screen.findByTestId('form-generate'));
    expect(await screen.findByTestId('generator')).toBeInTheDocument();
    await systemBack();
    await waitFor(() => expect(screen.queryByTestId('generator')).toBeNull());
    expect(screen.getByTestId('entry-form')).toHaveAttribute('data-mode', 'edit');
    await systemBack();
    await waitFor(() => expect(screen.queryByTestId('entry-form')).toBeNull());
    expect(screen.getByTestId('entry-detail')).toBeInTheDocument();
    await systemBack();
    await waitFor(() => expect(screen.queryByTestId('entry-detail')).toBeNull());
  });

  it('back on "Discard changes?" keeps editing; the next back asks again', async () => {
    const { user } = setup();
    await user.click(await row('GitHub'));
    await user.click(await screen.findByTestId('detail-edit'));
    await user.type(await screen.findByTestId('form-title'), 'x');
    await systemBack();
    expect(await screen.findByTestId('form-discard-dialog')).toBeInTheDocument();
    await systemBack();
    await waitFor(() => expect(screen.queryByTestId('form-discard-dialog')).toBeNull());
    expect(screen.getByTestId('entry-form')).toBeInTheDocument();
    await systemBack();
    expect(await screen.findByTestId('form-discard-dialog')).toBeInTheDocument();
  });

  it('back clears a search before anything else', async () => {
    const { user } = setup();
    await screen.findAllByTestId('entry-row');
    await user.type(screen.getByTestId('search-input'), 'git');
    await waitFor(() => expect(screen.getAllByTestId('entry-row')).toHaveLength(1));
    await systemBack();
    expect(screen.getByTestId('search-input')).toHaveValue('');
    await waitFor(() => expect(screen.getAllByTestId('entry-row')).toHaveLength(3));
  });
});

/** A finger on a row: down, a few moves, up. */
function swipeRow(row: HTMLElement, path: [number, number][], end: 'pointerUp' | 'pointerCancel' = 'pointerUp') {
  const touch = { pointerType: 'touch', isPrimary: true, pointerId: 7 };
  const [x0, y0] = path[0];
  fireEvent.pointerDown(row, { ...touch, clientX: x0, clientY: y0 });
  for (const [x, y] of path.slice(1)) fireEvent.pointerMove(row, { ...touch, clientX: x, clientY: y });
  const [x1, y1] = path[path.length - 1];
  fireEvent[end](row, { ...touch, clientX: x1, clientY: y1 });
}

async function hold(element: HTMLElement) {
  fireEvent.pointerDown(element, { pointerType: 'touch', isPrimary: true, pointerId: 8, clientX: 50, clientY: 20 });
  await new Promise((resolve) => setTimeout(resolve, 560));
  fireEvent.pointerUp(element, { pointerType: 'touch', isPrimary: true, pointerId: 8, clientX: 50, clientY: 20 });
}

describe('Phone gestures (US-16 AC 5, AC 6)', () => {
  it('swipe left deletes the entry, with Undo', async () => {
    const { calls } = setup();
    const github = await row('GitHub');
    const touch = { pointerType: 'touch', isPrimary: true, pointerId: 7 };
    fireEvent.pointerDown(github, { ...touch, clientX: 300, clientY: 20 });
    fireEvent.pointerMove(github, { ...touch, clientX: 280, clientY: 21 });
    fireEvent.pointerMove(github, { ...touch, clientX: 120, clientY: 22 });
    // While swiping, the strip behind says what letting go does.
    expect(screen.getByTestId('swipe-action')).toHaveAttribute('data-action', 'delete');
    expect(screen.getByTestId('swipe-action')).toHaveAttribute('data-armed', 'true');
    fireEvent.pointerUp(github, { ...touch, clientX: 120, clientY: 22 });
    await waitFor(() => expect(calls.some((c) => c.cmd === 'delete_entry')).toBe(true));
    await waitFor(() => expect(screen.getAllByTestId('entry-row')).toHaveLength(2));
    expect(screen.getByTestId('toast-undo')).toBeInTheDocument();
    expect(screen.queryByTestId('panel')).toBeNull();
  });

  it('swipe right copies the password and keeps the row', async () => {
    const { calls } = setup();
    const github = await row('GitHub');
    swipeRow(github, [
      [40, 20],
      [60, 20],
      [220, 22],
    ]);
    expect(calls.filter((c) => c.cmd === 'copy_password')).toEqual([{ cmd: 'copy_password', args: { id: github.dataset.entryId } }]);
    await waitFor(() => expect(screen.queryByTestId('swipe-action')).toBeNull());
    expect(screen.getAllByTestId('entry-row')).toHaveLength(3);
    expect(calls.some((c) => c.cmd === 'delete_entry')).toBe(false);
  });

  it('a short swipe, a vertical move or a cancelled one does nothing', async () => {
    const { calls } = setup();
    const github = await row('GitHub');
    swipeRow(github, [
      [300, 20],
      [315, 20],
      [330, 21],
    ]);
    swipeRow(github, [
      [300, 20],
      [302, 60],
      [100, 200],
    ]);
    swipeRow(
      github,
      [
        [300, 20],
        [280, 20],
        [60, 20],
      ],
      'pointerCancel',
    );
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(calls.some((c) => c.cmd === 'delete_entry' || c.cmd.startsWith('copy_'))).toBe(false);
    expect(screen.queryByTestId('swipe-action')).toBeNull();
  });

  it('the tap that ends a swipe does not open the entry', async () => {
    setup();
    const github = await row('GitHub');
    swipeRow(github, [
      [40, 20],
      [60, 20],
      [80, 20],
    ]);
    fireEvent.click(github);
    expect(screen.queryByTestId('panel')).toBeNull();
  });

  it('a long-press opens the row menu as a bottom sheet; back closes it', async () => {
    const { user } = setup();
    await hold(await row('Netflix'));
    const sheet = await screen.findByTestId('context-menu');
    expect(sheet).toHaveAttribute('data-sheet', 'true');
    expect(screen.getByTestId('context-menu-title')).toHaveTextContent('Netflix');
    for (const id of ['menu-copy-username', 'menu-copy-password', 'menu-edit', 'menu-delete']) {
      expect(within(sheet).getByTestId(id)).toBeInTheDocument();
    }
    // The click that ends the long-press doesn't open the entry.
    expect(screen.queryByTestId('panel')).toBeNull();
    await systemBack();
    await waitFor(() => expect(screen.queryByTestId('context-menu')).toBeNull());

    // A tap outside closes the sheet, and only that: the row under it stays closed.
    await hold(await row('Netflix'));
    await screen.findByTestId('context-menu');
    // Touching down must not close it yet: the backdrop has to be there for the click.
    const backdrop = screen.getByTestId('context-menu-backdrop');
    fireEvent.pointerDown(backdrop, { pointerType: 'touch', isPrimary: true, pointerId: 9 });
    expect(screen.getByTestId('context-menu')).toBeInTheDocument();
    await user.click(backdrop);
    await waitFor(() => expect(screen.queryByTestId('context-menu')).toBeNull());
    expect(screen.queryByTestId('panel')).toBeNull();

    await hold(await row('Netflix'));
    await user.click(within(await screen.findByTestId('context-menu')).getByTestId('menu-edit'));
    expect(await screen.findByTestId('entry-form')).toHaveAttribute('data-mode', 'edit');
  });

  it('a long-press on a group opens its menu (US-12 AC 4)', async () => {
    const { user } = setup();
    await screen.findAllByTestId('entry-row');
    await user.click(screen.getByTestId('nav-groups'));
    const money = within(screen.getByTestId('groups-screen')).getAllByTestId('sidebar-group')[1];
    await hold(money);
    expect(await screen.findByTestId('context-menu-title')).toHaveTextContent('Money');
    expect(within(screen.getByTestId('context-menu')).getByTestId('menu-rename-group')).toBeInTheDocument();
    // Still on the groups list: the long-press didn't open the group.
    expect(screen.getByTestId('groups-screen')).toBeInTheDocument();
  });
});

describe('Backup copy on the phone (US-16 AC 12, 13)', () => {
  it('a new vault shows the "stored only on this phone" banner; Save a copy saves a backup', async () => {
    const { calls, props, user } = setup({ storedOnlyHere: true, backup: 'saved' });
    const banner = await screen.findByTestId('stored-here-banner');
    expect(banner).toHaveTextContent('This vault is stored only on this phone. Use Save a copy to keep a backup.');
    await user.click(within(banner).getByTestId('stored-here-save-copy'));
    await waitFor(() => expect(calls.some((c) => c.cmd === 'save_backup_copy')).toBe(true));
    expect(await screen.findByText('Copy saved')).toBeInTheDocument();
    expect(props.onoverview).toHaveBeenCalledWith(expect.objectContaining({ storedOnlyHere: false }));
  });

  it('Dismiss hides the banner for good', async () => {
    const { calls, props, user } = setup({ storedOnlyHere: true });
    await user.click(await screen.findByTestId('stored-here-dismiss'));
    await waitFor(() => expect(calls.some((c) => c.cmd === 'dismiss_stored_only_here')).toBe(true));
    expect(props.onoverview).toHaveBeenCalledWith(expect.objectContaining({ storedOnlyHere: false }));
    expect(calls.some((c) => c.cmd === 'save_backup_copy')).toBe(false);
  });

  it('no banner for a vault that has a backup or was opened', async () => {
    setup();
    await screen.findAllByTestId('entry-row');
    expect(screen.queryByTestId('stored-here-banner')).toBeNull();
  });

  it('the app bar menu has Save a copy…; Back closes the menu', async () => {
    const { calls, user } = setup({ backup: 'saved' });
    await screen.findAllByTestId('entry-row');
    await user.click(screen.getByTestId('appbar-more'));
    const sheet = await screen.findByTestId('context-menu');
    expect(sheet).toHaveAttribute('data-sheet', 'true');
    await systemBack();
    await waitFor(() => expect(screen.queryByTestId('context-menu')).toBeNull());

    await user.click(screen.getByTestId('appbar-more'));
    await user.click(within(await screen.findByTestId('context-menu')).getByTestId('menu-save-copy'));
    await waitFor(() => expect(calls.some((c) => c.cmd === 'save_backup_copy')).toBe(true));
    expect(await screen.findByText('Copy saved')).toBeInTheDocument();
    expect(screen.queryByTestId('context-menu')).toBeNull();
  });

  it('a cancelled picker says nothing', async () => {
    const first = setup({ backup: 'cancelled' });
    await screen.findAllByTestId('entry-row');
    await first.user.click(screen.getByTestId('appbar-more'));
    await first.user.click(within(await screen.findByTestId('context-menu')).getByTestId('menu-save-copy'));
    await waitFor(() => expect(first.calls.some((c) => c.cmd === 'save_backup_copy')).toBe(true));
    expect(screen.queryByText('Copy saved')).toBeNull();
    expect(first.props.onoverview).not.toHaveBeenCalled();
  });

  it('a failed write shows the reason', async () => {
    const { user } = setup({ backup: 'error' });
    await screen.findAllByTestId('entry-row');
    await user.click(screen.getByTestId('appbar-more'));
    await user.click(within(await screen.findByTestId('context-menu')).getByTestId('menu-save-copy'));
    expect(await screen.findByText('Could not save the copy: no space left')).toBeInTheDocument();
  });
});
