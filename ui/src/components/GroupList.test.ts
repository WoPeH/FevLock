import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import GroupList from './GroupList.svelte';
import { toasts } from '../lib/toasts.svelte';
import type { GroupInfo } from '../lib/api';

const GROUPS: GroupInfo[] = [
  { id: 'g1', name: 'General', entryCount: 3, isDefault: true },
  { id: 'g2', name: 'Work', entryCount: 0, isDefault: false },
];

function setup(answer: string | null = null) {
  const props = {
    groups: GROUPS,
    activeId: 'g2',
    onselect: vi.fn(),
    oncreate: vi.fn(async () => answer),
    onrename: vi.fn(async () => answer),
    oncontextmenu: vi.fn(),
  };
  render(GroupList, { props });
  return { props, user: userEvent.setup() };
}

const input = () => screen.getByTestId('group-name-input') as HTMLInputElement;
const groupButton = (name: string) => screen.getAllByTestId('sidebar-group').find((b) => b.textContent?.includes(name))!;

describe('GroupList (US-12)', () => {
  it('lists the groups with their counts; the active one is marked (AC 2, AC 7)', async () => {
    const { props, user } = setup();
    const buttons = screen.getAllByTestId('sidebar-group');
    expect(buttons.map((b) => b.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['General 3', 'Work 0']);
    expect(buttons[1]).toHaveAttribute('aria-current', 'page');
    expect(buttons[0]).toHaveAttribute('data-default', 'true');
    await user.click(buttons[0]);
    expect(props.onselect).toHaveBeenCalledWith('g1');
  });

  it('+ New group opens a focused name field; Enter saves (AC 3)', async () => {
    const { props, user } = setup();
    await user.click(screen.getByTestId('sidebar-new-group'));
    expect(input()).toHaveFocus();
    expect(screen.queryByTestId('sidebar-new-group')).not.toBeInTheDocument();
    await user.keyboard('Banking{Enter}');
    expect(props.oncreate).toHaveBeenCalledWith('Banking');
    expect(screen.queryByTestId('group-name-input')).not.toBeInTheDocument();
    expect(screen.getByTestId('sidebar-new-group')).toBeInTheDocument();
  });

  it("Rust's message shows under the field, which stays open (AC 3)", async () => {
    const { user } = setup('A group with this name already exists');
    await user.click(screen.getByTestId('sidebar-new-group'));
    await user.keyboard('work {Enter}');
    expect(await screen.findByTestId('group-name-error')).toHaveTextContent('A group with this name already exists');
    expect(input()).toHaveValue('work ');
    expect(input()).toHaveFocus();
    expect(input()).toHaveAttribute('aria-invalid', 'true');
    // Typing again clears the message.
    await user.keyboard('x');
    expect(screen.queryByTestId('group-name-error')).not.toBeInTheDocument();
  });

  it('Esc cancels without saving and does not reach the window (AC 3)', async () => {
    const { props, user } = setup();
    const windowEsc = vi.fn();
    window.addEventListener('keydown', windowEsc);
    await user.click(screen.getByTestId('sidebar-new-group'));
    await user.keyboard('Banking{Escape}');
    window.removeEventListener('keydown', windowEsc);
    expect(props.oncreate).not.toHaveBeenCalled();
    expect(screen.queryByTestId('group-name-input')).not.toBeInTheDocument();
    expect(windowEsc.mock.calls.some(([e]) => (e as KeyboardEvent).key === 'Escape')).toBe(false);
  });

  it('clicking away saves what was typed, and cancels an empty field', async () => {
    const { props, user } = setup();
    await user.click(screen.getByTestId('sidebar-new-group'));
    await user.click(document.body);
    expect(props.oncreate).not.toHaveBeenCalled();
    expect(screen.queryByTestId('group-name-input')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('sidebar-new-group'));
    await user.keyboard('Banking');
    await user.click(document.body);
    expect(props.oncreate).toHaveBeenCalledWith('Banking');
  });

  it('clicking away with a rejected name closes the field and shows a toast', async () => {
    const show = vi.spyOn(toasts, 'show');
    const { user } = setup('A group with this name already exists');
    await user.click(screen.getByTestId('sidebar-new-group'));
    await user.keyboard('Work');
    await user.click(document.body);
    await vi.waitFor(() => expect(screen.queryByTestId('group-name-input')).not.toBeInTheDocument());
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ kind: 'error', message: 'A group with this name already exists' }));
    toasts.clear();
  });

  it('double-click renames in place, the name selected (AC 4)', async () => {
    const { props, user } = setup();
    await user.dblClick(groupButton('Work'));
    expect(input()).toHaveValue('Work');
    expect(input()).toHaveFocus();
    expect([input().selectionStart, input().selectionEnd]).toEqual([0, 4]);
    await user.keyboard('Job{Enter}');
    expect(props.onrename).toHaveBeenCalledWith('g2', 'Job');
  });

  it('an unchanged name closes the field without saving', async () => {
    const { props, user } = setup();
    await user.dblClick(groupButton('General'));
    await user.keyboard('{End} {Enter}');
    expect(props.onrename).not.toHaveBeenCalled();
    expect(screen.queryByTestId('group-name-input')).not.toBeInTheDocument();
  });

  it('right-click asks for the group menu (AC 4)', async () => {
    const { props, user } = setup();
    await user.pointer({ keys: '[MouseRight]', target: groupButton('Work') });
    expect(props.oncontextmenu).toHaveBeenCalledWith('g2', expect.any(Number), expect.any(Number));
  });
});
