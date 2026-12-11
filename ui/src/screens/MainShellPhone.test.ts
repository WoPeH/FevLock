// The phone layout of the main view (US-16): the same MainShell on Android.
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import MainShell from './MainShell.svelte';
import { OVERVIEW, detailOf, fakeBackend, summary } from '../test/ipc';
import type { EntrySummary, GroupInfo, SearchHit, VaultOverview, View } from '../lib/api';

vi.mock('../lib/platform', () => ({ isAndroid: true, kdfBenchEnabled: false }));

function setup() {
  const entries: EntrySummary[] = [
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
    },
    { events: true },
  );
  const props = { overview, onlock: vi.fn(), onoverview: vi.fn() };
  render(MainShell, { props });
  return { calls, props, user: userEvent.setup() };
}

const row = async (title: string) =>
  (await screen.findAllByTestId('entry-row')).find((r) => within(r).getByTestId('entry-title').textContent === title)!;

/** The system back gesture: Tauri makes the webview go back in its history. */
async function systemBack() {
  history.back();
  await new Promise((resolve) => setTimeout(resolve, 20));
}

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
