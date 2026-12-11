import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import ConfirmDialog from './ConfirmDialog.svelte';

function setup(busy = false) {
  const onchoose = vi.fn();
  render(ConfirmDialog, {
    props: {
      testid: 'dialog',
      title: 'Delete "Work"?',
      message: 'Its 2 entries move to General.',
      busy,
      actions: [
        { value: 'cancel', label: 'Cancel', testid: 'dialog-cancel', cancel: true },
        { value: 'delete', label: 'Delete group', testid: 'dialog-confirm', variant: 'primary' },
      ],
      onchoose,
    },
  });
  return { onchoose, user: userEvent.setup() };
}

describe('ConfirmDialog', () => {
  it('starts on the first action and keeps Tab inside (US-14 AC 5)', async () => {
    const outside = document.createElement('button');
    outside.textContent = 'behind the dialog';
    document.body.prepend(outside);
    const { user } = setup();
    const cancel = screen.getByTestId('dialog-cancel');
    const confirm = screen.getByTestId('dialog-confirm');
    expect(cancel).toHaveFocus();
    await user.tab();
    expect(confirm).toHaveFocus();
    await user.tab();
    expect(cancel).toHaveFocus();
    await user.tab({ shift: true });
    expect(confirm).toHaveFocus();
    outside.remove();
  });

  it('Esc picks the cancel action', async () => {
    const { onchoose, user } = setup();
    await user.keyboard('{Escape}');
    expect(onchoose).toHaveBeenCalledWith('cancel');
  });
});
