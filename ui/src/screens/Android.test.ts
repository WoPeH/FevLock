// The pre-vault screens in the Android app (US-16) and in the spike S1 test build.
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import CreateVault from './CreateVault.svelte';
import Welcome from './Welcome.svelte';
import Unlock from './Unlock.svelte';
import { fakeBackend, OVERVIEW } from '../test/ipc';
import { toasts } from '../lib/toasts.svelte';

vi.mock('../lib/platform', () => ({ isAndroid: true, kdfBenchEnabled: true }));

const STRONG = 'correct horse battery staple';

describe('Android: create vault (US-16 AC 10)', () => {
  it('has no location picker and stores the vault in app storage', async () => {
    const calls = fakeBackend({
      check_strength: () => ({ strength: 'Strong', longEnough: true }),
      create_vault: () => OVERVIEW,
    });
    const oncreated = vi.fn();
    render(CreateVault, { props: { oncreated, oncancel: vi.fn() } });
    const user = userEvent.setup();
    expect(screen.queryByTestId('create-choose-location')).toBeNull();
    expect(screen.getByTestId('create-stored-here')).toHaveTextContent('on this phone');
    await user.type(screen.getByTestId('create-name'), 'Personal');
    await user.type(screen.getByTestId('create-password'), STRONG);
    await user.type(screen.getByTestId('create-confirm'), STRONG);
    await user.click(screen.getByTestId('create-submit'));
    await vi.waitFor(() => expect(oncreated).toHaveBeenCalled());
    expect(calls.find((c) => c.cmd === 'create_vault')?.args).toEqual({
      name: 'Personal',
      path: null,
      password: STRONG,
      overwrite: false,
    });
  });
});

describe('Android: welcome and unlock', () => {
  it('offers "Open existing vault" (the system file picker, US-16 AC 11)', () => {
    fakeBackend({});
    render(Welcome, { props: { oncreate: vi.fn(), onopen: vi.fn() } });
    expect(screen.getByTestId('welcome-create')).toBeInTheDocument();
    expect(screen.getByTestId('welcome-open')).toBeInTheDocument();
  });

  it('offers "Open another vault" on the unlock screen', () => {
    fakeBackend({});
    render(Unlock, {
      props: { displayName: 'Personal', onunlocked: vi.fn(), onopenother: vi.fn(), oncreatenew: vi.fn() },
    });
    expect(screen.getByTestId('unlock-open-other')).toBeInTheDocument();
    expect(screen.getByTestId('unlock-create-new')).toBeInTheDocument();
  });
});

describe('Spike S1 test build', () => {
  it('runs the unlock speed test and shows the timings', async () => {
    const calls = fakeBackend({
      kdf_benchmark: () => ({
        cpuThreads: 8,
        timings: [
          { memoryMib: 64, iterations: 3, parallelism: 1, millis: 1234 },
          { memoryMib: 19, iterations: 2, parallelism: 1, millis: 210 },
        ],
      }),
    });
    render(Welcome, { props: { oncreate: vi.fn(), onopen: vi.fn() } });
    await userEvent.setup().click(screen.getByTestId('kdf-bench-run'));
    const table = await screen.findByTestId('kdf-bench-result');
    expect(table).toHaveTextContent('64 MiB');
    expect(table).toHaveTextContent('1.23 s');
    expect(table).toHaveTextContent('0.21 s');
    expect(screen.getByTestId('kdf-bench')).toHaveTextContent('CPU threads: 8');
    expect(calls.filter((c) => c.cmd === 'kdf_benchmark')).toHaveLength(1);
  });

  it('shows how long the unlock took', async () => {
    fakeBackend({ unlock_vault: () => ({ overview: OVERVIEW, recovery: null }) });
    const onunlocked = vi.fn();
    render(Unlock, {
      props: { displayName: 'Personal', onunlocked, onopenother: vi.fn(), oncreatenew: vi.fn() },
    });
    const user = userEvent.setup();
    await user.type(screen.getByTestId('unlock-password'), STRONG);
    await user.click(screen.getByTestId('unlock-submit'));
    await vi.waitFor(() => expect(onunlocked).toHaveBeenCalled());
    expect(toasts.items.at(-1)?.message).toMatch(/^Unlocked in \d+\.\d\d s$/);
  });
});
