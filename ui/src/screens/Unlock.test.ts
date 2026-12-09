import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import Unlock from './Unlock.svelte';
import { fakeBackend, fail, OVERVIEW, type Handler } from '../test/ipc';

function setup(unlock: Handler, notice: string | null = null) {
  const calls = fakeBackend({ unlock_vault: unlock });
  const props = {
    displayName: 'Personal',
    notice,
    onunlocked: vi.fn(),
    onopenother: vi.fn(),
    oncreatenew: vi.fn(),
  };
  render(Unlock, { props });
  return { calls, props, user: userEvent.setup() };
}

describe('Unlock (US-02)', () => {
  it('shows the vault name and focuses the password field (AC 1)', () => {
    setup(() => ({ overview: OVERVIEW, recovery: null }));
    expect(screen.getByTestId('unlock-vault-name')).toHaveTextContent('Personal');
    expect(screen.getByTestId('unlock-password')).toHaveFocus();
  });

  it('unlocks with Enter and passes the result on (AC 2)', async () => {
    const result = { overview: OVERVIEW, recovery: null };
    const { calls, props, user } = setup(() => result);
    await user.type(screen.getByTestId('unlock-password'), 'master password{Enter}');
    await waitFor(() => expect(props.onunlocked).toHaveBeenCalledWith(result));
    expect(calls.find((c) => c.cmd === 'unlock_vault')?.args).toEqual({ password: 'master password' });
  });

  it('disables Unlock while the field is empty', () => {
    setup(() => ({ overview: OVERVIEW, recovery: null }));
    expect(screen.getByTestId('unlock-submit')).toBeDisabled();
  });

  it('on a wrong password: shakes, shows the message, clears and refocuses (AC 3)', async () => {
    const { props, user } = setup(fail('WrongPassword', 'Wrong master password'));
    const field = screen.getByTestId('unlock-password');
    await user.type(field, 'nope{Enter}');
    expect(await screen.findByTestId('unlock-error')).toHaveTextContent('Wrong master password');
    expect(field).toHaveValue('');
    expect(field).toHaveFocus();
    expect(field.closest('.password')).toHaveClass('shake');
    expect(props.onunlocked).not.toHaveBeenCalled();
  });

  it.each([
    ['NotAVault', "This file can't be opened as a FevLock vault"],
    ['NewerVersion', 'This vault was made with a newer version of FevLock'],
    ['UnsupportedSettings', "This vault uses settings this version of FevLock doesn't support"],
    ['VaultNotFound', 'Vault file not found'],
  ] as const)('shows the %s message without shaking (AC 4–7)', async (code, message) => {
    const { user } = setup(fail(code, message));
    const field = screen.getByTestId('unlock-password');
    await user.type(field, 'whatever{Enter}');
    expect(await screen.findByTestId('unlock-error')).toHaveTextContent(message);
    expect(field.closest('.password')).not.toHaveClass('shake');
  });

  it('shows progress and blocks a second attempt while the key is derived (AC 10)', async () => {
    let finish!: (value: unknown) => void;
    const { calls, props, user } = setup(() => new Promise((resolve) => (finish = resolve)));
    await user.type(screen.getByTestId('unlock-password'), 'master password{Enter}');
    expect(await screen.findByTestId('unlock-progress')).toBeVisible();
    expect(screen.getByTestId('unlock-submit')).toBeDisabled();
    expect(screen.getByTestId('unlock-password')).toBeDisabled();
    await user.keyboard('{Enter}');
    expect(calls.filter((c) => c.cmd === 'unlock_vault')).toHaveLength(1);
    finish({ overview: OVERVIEW, recovery: null });
    // On success the app switches screens; the progress indicator stays until then.
    await waitFor(() => expect(props.onunlocked).toHaveBeenCalledOnce());
  });

  it('offers Open another vault and Create new vault (AC 9)', async () => {
    const { props, user } = setup(() => null);
    await user.click(screen.getByTestId('unlock-open-other'));
    await user.click(screen.getByTestId('unlock-create-new'));
    expect(props.onopenother).toHaveBeenCalledOnce();
    expect(props.oncreatenew).toHaveBeenCalledOnce();
  });

  it('shows a notice from the app, for example after picking an invalid file', () => {
    setup(() => null, "This file can't be opened as a FevLock vault");
    expect(screen.getByTestId('unlock-notice')).toHaveTextContent("can't be opened");
  });
});
