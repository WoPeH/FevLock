// "Vaults on this phone" (Android, US-18 AC 1–8).
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import PhoneVaults from './PhoneVaults.svelte';
import App from '../App.svelte';
import { fakeBackend, fail, type Handler } from '../test/ipc';
import { BACK_EVENT, type PhoneVault, type StartupState } from '../lib/api';

vi.mock('../lib/platform', () => ({ isAndroid: true, kdfBenchEnabled: false }));

const HOUR = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

const VAULTS: PhoneVault[] = [
  { fileName: 'Work.fevlock', displayName: 'Work', changedAt: ago(2 * HOUR) },
  { fileName: 'Old (2).fevlock', displayName: 'Old (2)', changedAt: ago(3 * 24 * HOUR) },
];

const UNLOCK: StartupState = { kind: 'unlock', displayName: 'Personal', fileName: 'Personal.fevlock' };

describe('Vaults on this phone', () => {
  function setup() {
    const calls = fakeBackend({});
    const props = { vaults: VAULTS, onchoose: vi.fn(), onbrowse: vi.fn(), oncancel: vi.fn() };
    const view = render(PhoneVaults, { props });
    return { calls, props, view, user: userEvent.setup() };
  }

  it('lists each vault with its name and when it was last changed, in the order given (AC 2)', () => {
    setup();
    expect(screen.getByRole('heading')).toHaveTextContent('Vaults on this phone');
    const rows = screen.getAllByTestId('phone-vault-row');
    expect(rows.map((row) => within(row).getByTestId('phone-vault-name').textContent)).toEqual(['Work', 'Old (2)']);
    expect(rows.map((row) => within(row).getByTestId('phone-vault-changed').textContent)).toEqual([
      '2h ago',
      '3d ago',
    ]);
    expect(screen.getByTestId('phone-vaults-browse')).toHaveTextContent('Browse files…');
    expect(screen.getByTestId('phone-vaults-cancel')).toHaveTextContent('Cancel');
  });

  it('chooses a vault by its file name (AC 4)', async () => {
    const { props, user } = setup();
    await user.click(screen.getAllByTestId('phone-vault-row')[1]);
    expect(props.onchoose).toHaveBeenCalledWith('Old (2).fevlock');
  });

  it('Browse files… asks for the picker (AC 6), and Cancel and back go back (AC 8)', async () => {
    const { props, user } = setup();
    await user.click(screen.getByTestId('phone-vaults-browse'));
    expect(props.onbrowse).toHaveBeenCalledOnce();
    await user.click(screen.getByTestId('phone-vaults-cancel'));
    window.dispatchEvent(new Event(BACK_EVENT));
    expect(props.oncancel).toHaveBeenCalledTimes(2);
    expect(props.onchoose).not.toHaveBeenCalled();
  });

  it('takes back from Android while it is shown, and gives it back when it closes', async () => {
    const { calls, props, view } = setup();
    const told = () => calls.filter((c) => c.cmd === 'set_back_layers').map((c) => c.args.open);
    await waitFor(() => expect(told()).toEqual([true]));
    view.unmount();
    await waitFor(() => expect(told()).toEqual([true, false]));
    window.dispatchEvent(new Event(BACK_EVENT));
    expect(props.oncancel).not.toHaveBeenCalled();
  });
});

describe('Open another vault on Android (US-18)', () => {
  function setup(startup: StartupState, handlers: Record<string, Handler>) {
    const calls = fakeBackend({ startup_state: () => startup, ...handlers }, { events: true });
    render(App);
    return { calls, user: userEvent.setup(), called: (cmd: string) => calls.some((c) => c.cmd === cmd) };
  }

  const entryPoints: [string, StartupState, string][] = [
    ['the unlock screen', UNLOCK, 'unlock-open-other'],
    ['the welcome screen', { kind: 'welcome' }, 'welcome-open'],
    [
      '"Vault file not found"',
      { kind: 'vaultMissing', displayName: 'Personal', path: 'Personal.fevlock', hasRecovery: false },
      'missing-open-other',
    ],
  ];

  for (const [where, startup, button] of entryPoints) {
    it(`shows the vaults stored in the app instead of the picker, from ${where} (AC 1)`, async () => {
      const { user, called } = setup(startup, { phone_vaults: () => VAULTS });
      await user.click(await screen.findByTestId(button));
      expect(await screen.findByTestId('screen-phone-vaults')).toBeVisible();
      expect(screen.getAllByTestId('phone-vault-row')).toHaveLength(2);
      expect(called('choose_existing_vault')).toBe(false);
    });
  }

  it('opens the picker straight away when the app stores no other vault (AC 7)', async () => {
    const { user, called } = setup(UNLOCK, {
      phone_vaults: () => [],
      choose_existing_vault: () => ({ kind: 'unlock', displayName: 'Picked', fileName: 'Picked.fevlock' }),
    });
    await user.click(await screen.findByTestId('unlock-open-other'));
    expect(await screen.findByTestId('unlock-vault-name')).toHaveTextContent('Picked');
    expect(called('phone_vaults')).toBe(true);
    expect(screen.queryByTestId('screen-phone-vaults')).not.toBeInTheDocument();
  });

  it('a chosen vault shows on the unlock screen with the password field focused (AC 4)', async () => {
    const { user, calls } = setup(UNLOCK, {
      phone_vaults: () => VAULTS,
      choose_phone_vault: () => ({ kind: 'unlock', displayName: 'Work', fileName: 'Work.fevlock' }),
    });
    await user.click(await screen.findByTestId('unlock-open-other'));
    await user.click((await screen.findAllByTestId('phone-vault-row'))[0]);
    expect(await screen.findByTestId('unlock-vault-name')).toHaveTextContent('Work');
    expect(calls.find((c) => c.cmd === 'choose_phone_vault')?.args).toEqual({ fileName: 'Work.fevlock' });
    await waitFor(() => expect(screen.getByTestId('unlock-password')).toHaveFocus());
  });

  it('Browse files… opens the picker, and a cancelled picker stays on the list (AC 6)', async () => {
    const picked: StartupState = { kind: 'unlock', displayName: 'Picked', fileName: 'Picked.fevlock' };
    let answer: StartupState | null = null;
    const { user } = setup(UNLOCK, { phone_vaults: () => VAULTS, choose_existing_vault: () => answer });
    await user.click(await screen.findByTestId('unlock-open-other'));
    await user.click(await screen.findByTestId('phone-vaults-browse'));
    expect(screen.getByTestId('screen-phone-vaults')).toBeVisible();
    answer = picked;
    await user.click(screen.getByTestId('phone-vaults-browse'));
    expect(await screen.findByTestId('unlock-vault-name')).toHaveTextContent('Picked');
  });

  it('shows why a picked file cannot be opened on the list', async () => {
    const { user } = setup(UNLOCK, {
      phone_vaults: () => VAULTS,
      choose_existing_vault: fail('NotAVault', "This file can't be opened as a FevLock vault"),
    });
    await user.click(await screen.findByTestId('unlock-open-other'));
    await user.click(await screen.findByTestId('phone-vaults-browse'));
    expect(await screen.findByTestId('phone-vaults-error')).toHaveTextContent("can't be opened");
  });

  it('Cancel and back return to the screen before, and choose nothing (AC 8)', async () => {
    const { user, called } = setup(UNLOCK, { phone_vaults: () => VAULTS });
    await user.click(await screen.findByTestId('unlock-open-other'));
    await user.click(await screen.findByTestId('phone-vaults-cancel'));
    expect(await screen.findByTestId('unlock-vault-name')).toHaveTextContent('Personal');

    await user.click(screen.getByTestId('unlock-open-other'));
    await screen.findByTestId('screen-phone-vaults');
    window.dispatchEvent(new Event(BACK_EVENT));
    expect(await screen.findByTestId('unlock-vault-name')).toHaveTextContent('Personal');
    expect(called('choose_phone_vault')).toBe(false);
    expect(called('choose_existing_vault')).toBe(false);
  });
});
