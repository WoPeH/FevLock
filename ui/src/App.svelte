<script lang="ts">
  import { onMount } from 'svelte';
  import Welcome from './screens/Welcome.svelte';
  import CreateVault from './screens/CreateVault.svelte';
  import Unlock from './screens/Unlock.svelte';
  import VaultMissing from './screens/VaultMissing.svelte';
  import MainShell from './screens/MainShell.svelte';
  import RecoveryDialog from './components/RecoveryDialog.svelte';
  import {
    api,
    onVaultLocked,
    toCommandError,
    type RecoveryOffer,
    type StartupState,
    type VaultOverview,
  } from './lib/api';
  import { installShortcuts } from './lib/shortcuts';
  import { installActivity } from './lib/activity';
  import { cardIn, cardOut, viewIn, viewOut } from './lib/motion';

  type Screen =
    | { name: 'loading' }
    | { name: 'welcome' }
    | { name: 'create'; back: Screen }
    | { name: 'unlock'; displayName: string }
    | { name: 'missing'; displayName: string; path: string; hasRecovery: boolean }
    | { name: 'main'; overview: VaultOverview; recovery: RecoveryOffer | null };

  let screen = $state<Screen>({ name: 'loading' });
  /** An error from an action on the current card screen, such as "Open another vault". */
  let notice = $state<string | null>(null);

  function fromStartup(state: StartupState): Screen {
    switch (state.kind) {
      case 'welcome':
        return { name: 'welcome' };
      case 'unlock':
        return { name: 'unlock', displayName: state.displayName };
      case 'vaultMissing':
        return {
          name: 'missing',
          displayName: state.displayName,
          path: state.path,
          hasRecovery: state.hasRecovery,
        };
    }
  }

  function show(next: Screen) {
    notice = null;
    screen = next;
  }

  async function refreshStartup() {
    try {
      show(fromStartup(await api.startupState()));
    } catch (e) {
      notice = toCommandError(e).message;
      screen = { name: 'welcome' };
    }
  }

  async function lock() {
    if (screen.name !== 'main') return;
    try {
      await api.lockVault();
    } finally {
      await refreshStartup();
    }
  }

  async function openOther() {
    notice = null;
    try {
      const state = await api.chooseExistingVault();
      if (state) show(fromStartup(state));
    } catch (e) {
      notice = toCommandError(e).message;
    }
  }

  async function saveRecoveryCopy() {
    notice = null;
    try {
      const state = await api.saveRecoveryCopyAs();
      if (state) show(fromStartup(state));
    } catch (e) {
      notice = toCommandError(e).message;
    }
  }

  function createNew() {
    show({ name: 'create', back: screen });
  }

  onMount(() => {
    void refreshStartup();

    const removeShortcuts = installShortcuts(window, { lock: () => void lock() }, () => ({
      vaultOpen: screen.name === 'main',
      dev: import.meta.env.DEV,
    }));
    const removeActivity = installActivity(window, () => void api.activity().catch(() => {}));

    // Auto-lock happens in Rust (US-03 AC 2); it tells us with an event.
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void onVaultLocked(() => {
      if (screen.name === 'main') void refreshStartup();
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });

    return () => {
      disposed = true;
      removeShortcuts();
      removeActivity();
      unlisten?.();
    };
  });
</script>

<div class="stack">
  {#key screen.name}
    {#if screen.name === 'main'}
      <div class="layer" in:viewIn out:viewOut>
        <MainShell overview={screen.overview} onlock={() => void lock()} />
      </div>
    {:else if screen.name !== 'loading'}
      <div class="layer" in:cardIn out:cardOut>
        {#if screen.name === 'welcome'}
          <Welcome {notice} oncreate={createNew} onopen={openOther} />
        {:else if screen.name === 'create'}
          {@const back = screen.back}
          <CreateVault
            oncreated={(overview) => show({ name: 'main', overview, recovery: null })}
            oncancel={() => show(back)}
          />
        {:else if screen.name === 'unlock'}
          <Unlock
            displayName={screen.displayName}
            {notice}
            onunlocked={(result) => show({ name: 'main', overview: result.overview, recovery: result.recovery })}
            onopenother={openOther}
            oncreatenew={createNew}
          />
        {:else if screen.name === 'missing'}
          <VaultMissing
            displayName={screen.displayName}
            path={screen.path}
            hasRecovery={screen.hasRecovery}
            {notice}
            onopenother={openOther}
            oncreatenew={createNew}
            onsaverecovery={saveRecoveryCopy}
          />
        {/if}
      </div>
    {/if}
  {/key}
</div>

{#if screen.name === 'main' && screen.recovery}
  {@const current = screen}
  <RecoveryDialog
    offer={screen.recovery}
    onresolved={(overview) => {
      current.overview = overview;
      current.recovery = null;
    }}
  />
{/if}

<style>
  /* Screens share one cell, so the outgoing one fades while the next appears. */
  .stack {
    display: grid;
    height: 100%;
  }

  .layer {
    grid-area: 1 / 1;
    min-height: 0;
  }
</style>
