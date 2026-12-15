import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { emit } from '@tauri-apps/api/event';
import App from './App.svelte';
import { fakeBackend, fail, OVERVIEW, summary, type Handler } from './test/ipc';
import type { StartupState, UnlockResult } from './lib/api';

const UNLOCK: StartupState = { kind: 'unlock', displayName: 'Personal', fileName: 'Personal.fevlock' };

function setup(startup: StartupState | (() => StartupState), handlers: Record<string, Handler> = {}) {
  const calls = fakeBackend(
    {
      startup_state: typeof startup === 'function' ? startup : () => startup,
      ...handlers,
    },
    { events: true },
  );
  render(App);
  return { calls, user: userEvent.setup() };
}

async function unlockWith(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByTestId('unlock-password'), 'master password{Enter}');
  return screen.findByTestId('screen-main');
}

describe('App routing', () => {
  it('shows the welcome screen when no vault is remembered (US-01 AC 1)', async () => {
    setup({ kind: 'welcome' });
    expect(await screen.findByTestId('screen-welcome')).toBeVisible();
    expect(screen.getByTestId('welcome-create')).toHaveTextContent('Create new vault');
    expect(screen.getByTestId('welcome-open')).toHaveTextContent('Open existing vault');
  });

  it('shows the unlock screen for a remembered vault (US-02 AC 1)', async () => {
    setup(UNLOCK);
    expect(await screen.findByTestId('unlock-vault-name')).toHaveTextContent('Personal');
  });

  it('shows "Vault file not found" with the recovery option only when there is a copy (US-02 AC 4)', async () => {
    setup({ kind: 'vaultMissing', displayName: 'Personal', path: 'D:\\gone.fevlock', hasRecovery: true });
    expect(await screen.findByTestId('screen-vault-missing')).toHaveTextContent('Vault file not found');
    expect(screen.getByTestId('missing-path')).toHaveTextContent('D:\\gone.fevlock');
    expect(screen.getByTestId('missing-save-recovery')).toBeVisible();
  });

  it('hides "Save recovery copy as…" without a copy', async () => {
    setup({ kind: 'vaultMissing', displayName: 'Personal', path: 'D:\\gone.fevlock', hasRecovery: false });
    await screen.findByTestId('screen-vault-missing');
    expect(screen.queryByTestId('missing-save-recovery')).not.toBeInTheDocument();
  });

  it('goes from welcome to create and back', async () => {
    const { user } = setup({ kind: 'welcome' });
    await user.click(await screen.findByTestId('welcome-create'));
    expect(await screen.findByTestId('screen-create')).toBeVisible();
    await user.click(screen.getByTestId('create-cancel'));
    expect(await screen.findByTestId('screen-welcome')).toBeVisible();
  });

  it('shows an error when the picked file is not a vault, and stays on the screen', async () => {
    const { user } = setup({ kind: 'welcome' }, {
      choose_existing_vault: fail('NotAVault', "This file can't be opened as a FevLock vault"),
    });
    await user.click(await screen.findByTestId('welcome-open'));
    expect(await screen.findByTestId('welcome-error')).toHaveTextContent("can't be opened");
    expect(screen.getByTestId('screen-welcome')).toBeVisible();
  });

  it('switches to the unlock screen of a picked vault (US-02 AC 9)', async () => {
    const { user } = setup({ kind: 'welcome' }, {
      choose_existing_vault: () => ({ kind: 'unlock', displayName: 'Work', fileName: 'Work.fevlock' }),
    });
    await user.click(await screen.findByTestId('welcome-open'));
    expect(await screen.findByTestId('unlock-vault-name')).toHaveTextContent('Work');
  });

  it('stays put when the file dialog is cancelled', async () => {
    const { user } = setup(UNLOCK, { choose_existing_vault: () => null });
    await user.click(await screen.findByTestId('unlock-open-other'));
    expect(screen.getByTestId('screen-unlock')).toBeVisible();
    expect(screen.queryByTestId('unlock-notice')).not.toBeInTheDocument();
  });
});

describe('Main view and locking (US-03)', () => {
  const unlocked: UnlockResult = { overview: OVERVIEW, recovery: null };

  it('shows the empty shell after unlock', async () => {
    const { user } = setup(UNLOCK, { unlock_vault: () => unlocked });
    await unlockWith(user);
    expect(screen.getByTestId('statusbar-file')).toHaveTextContent('Personal.fevlock');
    expect(screen.getByTestId('statusbar-count')).toHaveTextContent('0 entries');
    expect(screen.getByTestId('statusbar-save-state')).toHaveTextContent('✓ Saved');
    expect(await screen.findByTestId('list-empty')).toHaveTextContent('No entries yet');
    expect(screen.getAllByTestId('sidebar-group').map((g) => g.textContent?.trim())).toEqual(['General 0']);
  });

  it('locks with the Lock button (AC 1)', async () => {
    const { calls, user } = setup(UNLOCK, { unlock_vault: () => unlocked });
    await unlockWith(user);
    await user.click(screen.getByTestId('sidebar-lock'));
    expect(await screen.findByTestId('screen-unlock')).toBeVisible();
    expect(calls.some((c) => c.cmd === 'lock_vault')).toBe(true);
  });

  it('locks with Ctrl+L (AC 1)', async () => {
    const { calls, user } = setup(UNLOCK, { unlock_vault: () => unlocked });
    await unlockWith(user);
    await user.keyboard('{Control>}l{/Control}');
    expect(await screen.findByTestId('screen-unlock')).toBeVisible();
    expect(calls.filter((c) => c.cmd === 'lock_vault')).toHaveLength(1);
  });

  it('returns to the unlock screen when Rust auto-locks (AC 2)', async () => {
    const { calls, user } = setup(UNLOCK, { unlock_vault: () => unlocked });
    await unlockWith(user);
    await emit('vault-locked', { reason: 'idle' });
    expect(await screen.findByTestId('screen-unlock')).toBeVisible();
    expect(calls.some((c) => c.cmd === 'lock_vault')).toBe(false);
  });

  it('asks about a recovery copy after unlock and restores it (US-02 AC 11)', async () => {
    const restored = { ...OVERVIEW, entryCount: 1 };
    let resolved = false;
    const { calls, user } = setup(UNLOCK, {
      unlock_vault: () => ({ overview: OVERVIEW, recovery: { kind: 'newer', savedAt: '2026-12-08T14:32:00Z' } }),
      resolve_recovery: () => {
        resolved = true;
        return restored;
      },
      list_entries: () => (resolved ? [summary(1, { title: 'Restored' })] : []),
    });
    await unlockWith(user);
    const dialog = await screen.findByTestId('recovery-dialog');
    expect(dialog).toHaveTextContent('Restore unsaved changes from');
    expect(screen.queryByTestId('recovery-save-copy')).not.toBeInTheDocument();
    expect(await screen.findByTestId('list-empty')).toBeInTheDocument();
    await user.click(screen.getByTestId('recovery-restore'));
    await waitFor(() => expect(screen.queryByTestId('recovery-dialog')).not.toBeInTheDocument());
    expect(calls.find((c) => c.cmd === 'resolve_recovery')?.args).toEqual({ choice: 'restore' });
    expect(screen.getByTestId('statusbar-count')).toHaveTextContent('1 entry');
    // The list loads again: it shows the restored data, not the file's version.
    const rows = await screen.findAllByTestId('entry-title');
    expect(rows.map((r) => r.textContent)).toEqual(['Restored']);
  });

  it('offers three choices when the vault changed since the recovery copy', async () => {
    const { user } = setup(UNLOCK, {
      unlock_vault: () => ({ overview: OVERVIEW, recovery: { kind: 'diverged', savedAt: '2026-12-08T14:32:00Z' } }),
      resolve_recovery: () => null, // "Save as a copy" dialog cancelled
    });
    await unlockWith(user);
    expect(await screen.findByTestId('recovery-dialog')).toHaveTextContent('the vault was changed since');
    await user.click(screen.getByTestId('recovery-save-copy'));
    expect(screen.getByTestId('recovery-dialog')).toBeVisible();
    expect(screen.getByTestId('recovery-discard')).toBeVisible();
    expect(screen.getByTestId('recovery-restore')).toHaveTextContent('Restore anyway');
  });

  it('asks before locking with unsaved changes (US-17 AC 3)', async () => {
    let forced: unknown[] = [];
    const { user } = setup(UNLOCK, {
      unlock_vault: () => unlocked,
      lock_vault: ({ force }) => {
        forced.push(force);
        return force ? undefined : Promise.reject({ code: 'UnsavedChanges', message: "Your changes aren't saved" });
      },
    });
    await unlockWith(user);
    await user.click(screen.getByTestId('sidebar-lock'));
    expect(await screen.findByTestId('unsaved-dialog')).toHaveTextContent("Your changes aren't saved");
    await user.click(screen.getByTestId('unsaved-cancel'));
    expect(screen.getByTestId('screen-main')).toBeVisible();

    await user.click(screen.getByTestId('sidebar-lock'));
    await user.click(await screen.findByTestId('unsaved-anyway'));
    expect(await screen.findByTestId('screen-unlock')).toBeVisible();
    expect(forced).toEqual([false, false, true]);
    forced = [];
  });

  it('asks when the window is closed with unsaved changes (US-17 AC 3)', async () => {
    const { calls, user } = setup(UNLOCK, { unlock_vault: () => unlocked });
    await unlockWith(user);
    await emit('close-blocked');
    expect(await screen.findByTestId('unsaved-anyway')).toHaveTextContent('Close anyway');
    await user.click(screen.getByTestId('unsaved-anyway'));
    await waitFor(() => expect(calls.some((c) => c.cmd === 'close_app')).toBe(true));
  });
});
