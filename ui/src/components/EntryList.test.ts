import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import EntryList from './EntryList.svelte';
import { summary } from '../test/ipc';
import type { EntrySummary } from '../lib/api';

function setup(entries: EntrySummary[], selectedId: string | null = null) {
  const props = {
    entries,
    selectedId,
    onselect: vi.fn(),
    onopen: vi.fn(),
    oncopyusername: vi.fn(),
    oncopypassword: vi.fn(),
    oncontextmenu: vi.fn(),
  };
  const result = render(EntryList, { props });
  return { props, result, user: userEvent.setup() };
}

const rows = () => screen.queryAllByTestId('entry-row');

describe('EntryList (US-04)', () => {
  it('shows title, username, domain, heart and modified time (AC 2)', () => {
    setup([summary(1, { title: 'GitHub', favorite: true }), summary(2, { username: '' })]);
    const [first, second] = rows();
    expect(within(first).getByTestId('entry-title')).toHaveTextContent('GitHub');
    expect(within(first).getByTestId('entry-username')).toHaveTextContent('user1@mail.com');
    expect(within(first).getByTestId('entry-domain')).toHaveTextContent('example.com');
    expect(within(first).getByTestId('entry-favorite')).toHaveAttribute('data-favorite', 'true');
    expect(within(first).getByTestId('entry-modified')).toHaveTextContent('3d ago');
    expect(first).toHaveAttribute('data-entry-id', 'e0001');
    expect(within(second).queryByTestId('entry-username')).not.toBeInTheDocument();
  });

  it('renders only the rows in view for 1,000 entries (AC 7)', () => {
    setup(Array.from({ length: 1000 }, (_, i) => summary(i)));
    expect(rows().length).toBeGreaterThan(10);
    expect(rows().length).toBeLessThan(40);
    expect(rows()[0]).toHaveAttribute('data-entry-id', 'e0000');
  });

  it('marks the selected row', () => {
    setup([summary(1), summary(2)], 'e0002');
    expect(rows()[1]).toHaveAttribute('aria-selected', 'true');
    expect(rows()[0]).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByTestId('entry-list')).toHaveAttribute('aria-activedescendant', 'entry-e0002');
  });

  it('selects and opens on click (AC 4) and focuses the list', async () => {
    const { props, user } = setup([summary(1), summary(2)]);
    await user.click(rows()[1]);
    expect(props.onselect).toHaveBeenCalledWith('e0002');
    expect(props.onopen).toHaveBeenCalledWith('e0002');
    expect(screen.getByTestId('entry-list')).toHaveFocus();
  });

  it('moves with ↑/↓ and opens with Enter (AC 5)', async () => {
    const { props, result, user } = setup([summary(1), summary(2), summary(3)]);
    screen.getByTestId('entry-list').focus();
    await user.keyboard('{ArrowDown}');
    expect(props.onselect).toHaveBeenLastCalledWith('e0001');
    await result.rerender({ selectedId: 'e0001' });
    await user.keyboard('{ArrowDown}{End}');
    expect(props.onselect.mock.calls.map((c) => c[0])).toEqual(['e0001', 'e0002', 'e0003']);
    await result.rerender({ selectedId: 'e0003' });
    await user.keyboard('{ArrowDown}');
    expect(props.onselect).toHaveBeenLastCalledWith('e0003');
    await user.keyboard('{Enter}');
    expect(props.onopen).toHaveBeenCalledWith('e0003');
  });

  it('copies with Ctrl+B / Ctrl+C while the list has focus (US-09 AC 2)', async () => {
    const { props, user } = setup([summary(1)], 'e0001');
    screen.getByTestId('entry-list').focus();
    await user.keyboard('{Control>}b{/Control}');
    await user.keyboard('{Control>}c{/Control}');
    expect(props.oncopyusername).toHaveBeenCalledWith('e0001');
    expect(props.oncopypassword).toHaveBeenCalledWith('e0001');
  });

  it('leaves Ctrl+C as a normal copy when text is selected', async () => {
    const { props, user } = setup([summary(1)], 'e0001');
    const list = screen.getByTestId('entry-list');
    list.focus();
    window.getSelection()?.selectAllChildren(within(rows()[0]).getByTestId('entry-title'));
    await user.keyboard('{Control>}c{/Control}');
    expect(props.oncopypassword).not.toHaveBeenCalled();
    window.getSelection()?.removeAllRanges();
  });

  it('opens the context menu on right-click (US-08 AC 1)', async () => {
    const { props, user } = setup([summary(1)]);
    await user.pointer({ keys: '[MouseRight]', target: rows()[0] });
    expect(props.onselect).toHaveBeenCalledWith('e0001');
    expect(props.oncontextmenu).toHaveBeenCalledWith('e0001', expect.any(Number), expect.any(Number));
  });
});
