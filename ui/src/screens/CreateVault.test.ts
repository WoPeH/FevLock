import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import CreateVault from './CreateVault.svelte';
import { fakeBackend, fail, OVERVIEW, type Handler } from '../test/ipc';

const PATH = 'C:\\Users\\me\\Documents\\Personal.fevlock';
const STRONG = 'correct horse battery staple';

function strength({ password }: Record<string, unknown>) {
  const p = String(password);
  return { strength: p === 'password' ? 'Weak' : p.length < 12 ? 'Fair' : 'Strong', longEnough: [...p].length >= 8 };
}

function setup(handlers: Record<string, Handler> = {}) {
  const calls = fakeBackend({
    check_strength: strength,
    choose_new_vault_path: () => PATH,
    create_vault: () => OVERVIEW,
    ...handlers,
  });
  const oncreated = vi.fn();
  const oncancel = vi.fn();
  render(CreateVault, { props: { oncreated, oncancel } });
  return { calls, oncreated, oncancel, user: userEvent.setup() };
}

async function fillValidForm(user: ReturnType<typeof userEvent.setup>, password = STRONG) {
  await user.type(screen.getByTestId('create-name'), 'Personal');
  await user.click(screen.getByTestId('create-choose-location'));
  await user.type(screen.getByTestId('create-password'), password);
  await user.type(screen.getByTestId('create-confirm'), password);
}

describe('CreateVault (US-01)', () => {
  it('focuses the name field', () => {
    setup();
    expect(screen.getByTestId('create-name')).toHaveFocus();
  });

  it('enables Create only when the form is complete (AC 2)', async () => {
    const { user } = setup();
    const create = screen.getByTestId('create-submit');
    expect(create).toBeDisabled();
    await user.type(screen.getByTestId('create-name'), 'Personal');
    await user.click(screen.getByTestId('create-choose-location'));
    expect(screen.getByTestId('create-path')).toHaveTextContent('Personal.fevlock');
    expect(create).toBeDisabled();
    await user.type(screen.getByTestId('create-password'), STRONG);
    expect(create).toBeDisabled();
    await user.type(screen.getByTestId('create-confirm'), STRONG);
    expect(create).toBeEnabled();
  });

  it('suggests the vault name as the file name', async () => {
    const { user, calls } = setup();
    await user.type(screen.getByTestId('create-name'), 'Work');
    await user.click(screen.getByTestId('create-choose-location'));
    expect(calls.find((c) => c.cmd === 'choose_new_vault_path')?.args).toEqual({ suggestedName: 'Work' });
  });

  it('shows "Passwords don\'t match" and keeps Create disabled (AC 3)', async () => {
    const { user } = setup();
    await fillValidForm(user);
    await user.type(screen.getByTestId('create-confirm'), 'x');
    expect(screen.getByTestId('create-mismatch')).toHaveTextContent("Passwords don't match");
    expect(screen.getByTestId('create-confirm')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByTestId('create-submit')).toBeDisabled();
  });

  it('shows the minimum length and keeps Create disabled below 8 characters (AC 4)', async () => {
    const { user } = setup();
    await fillValidForm(user, 'Ab1!xyz');
    expect(screen.getByTestId('create-length-hint')).toHaveTextContent('At least 8 characters');
    expect(screen.getByTestId('create-password')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByTestId('create-submit')).toBeDisabled();
  });

  it('counts characters, not bytes, for the minimum length', async () => {
    const { user } = setup();
    await fillValidForm(user, 'äöüäöüäö');
    expect(screen.getByTestId('create-submit')).toBeEnabled();
  });

  it('updates the strength indicator as I type (AC 5)', async () => {
    const { user } = setup();
    const meter = screen.getByTestId('create-strength');
    expect(meter).toHaveAttribute('data-strength', 'none');
    await user.type(screen.getByTestId('create-password'), 'abcdefgh');
    await waitFor(() => expect(meter).toHaveAttribute('data-strength', 'Fair'));
    await user.type(screen.getByTestId('create-password'), 'ijklmnop');
    await waitFor(() => expect(meter).toHaveAttribute('data-strength', 'Strong'));
    await user.clear(screen.getByTestId('create-password'));
    await waitFor(() => expect(meter).toHaveAttribute('data-strength', 'none'));
  });

  it('warns about a weak password but keeps Create enabled (AC 6)', async () => {
    const { user } = setup();
    await fillValidForm(user, 'password');
    await waitFor(() => expect(screen.getByTestId('create-weak-warning')).toBeVisible());
    expect(screen.getByTestId('create-submit')).toBeEnabled();
  });

  it('creates the vault and hands over the overview', async () => {
    const { user, calls, oncreated } = setup();
    await fillValidForm(user);
    await user.click(screen.getByTestId('create-submit'));
    await waitFor(() => expect(oncreated).toHaveBeenCalledWith(OVERVIEW));
    expect(calls.find((c) => c.cmd === 'create_vault')?.args).toEqual({
      name: 'Personal',
      path: PATH,
      password: STRONG,
      overwrite: false,
    });
  });

  it('asks before overwriting an existing file (AC 7)', async () => {
    let attempts = 0;
    const { user, calls, oncreated } = setup({
      create_vault: () => {
        attempts += 1;
        return attempts === 1
          ? Promise.reject({ code: 'FileExists', message: 'A file already exists at this location' })
          : OVERVIEW;
      },
    });
    await fillValidForm(user);
    await user.click(screen.getByTestId('create-submit'));
    expect(await screen.findByTestId('create-overwrite-dialog')).toBeVisible();
    expect(oncreated).not.toHaveBeenCalled();

    await user.click(screen.getByTestId('create-overwrite-confirm'));
    await waitFor(() => expect(oncreated).toHaveBeenCalledWith(OVERVIEW));
    const creates = calls.filter((c) => c.cmd === 'create_vault');
    expect(creates.map((c) => c.args.overwrite)).toEqual([false, true]);
  });

  it('does nothing when the overwrite is cancelled', async () => {
    const { user, calls, oncreated } = setup({
      create_vault: fail('FileExists', 'A file already exists at this location'),
    });
    await fillValidForm(user);
    await user.click(screen.getByTestId('create-submit'));
    await user.click(await screen.findByTestId('create-overwrite-cancel'));
    await waitFor(() => expect(screen.queryByTestId('create-overwrite-dialog')).not.toBeInTheDocument());
    expect(calls.filter((c) => c.cmd === 'create_vault')).toHaveLength(1);
    expect(oncreated).not.toHaveBeenCalled();
  });

  it('shows a save error from Rust', async () => {
    const { user } = setup({
      create_vault: fail('SaveFailed', 'The vault could not be saved: the disk is full'),
    });
    await fillValidForm(user);
    await user.click(screen.getByTestId('create-submit'));
    expect(await screen.findByTestId('create-error')).toHaveTextContent('the disk is full');
    expect(screen.getByTestId('create-submit')).toBeEnabled();
  });

  it('goes back with the Back button and with Esc', async () => {
    const { user, oncancel } = setup();
    await user.click(screen.getByTestId('create-cancel'));
    await user.keyboard('{Escape}');
    expect(oncancel).toHaveBeenCalledTimes(2);
  });

  it('shows the eye toggle on both password fields', async () => {
    const { user } = setup();
    const field = screen.getByTestId('create-password');
    expect(field).toHaveAttribute('type', 'password');
    await user.click(screen.getByTestId('create-password-toggle'));
    expect(field).toHaveAttribute('type', 'text');
    expect(screen.getByTestId('create-confirm-toggle')).toHaveAccessibleName('Show password');
  });
});
