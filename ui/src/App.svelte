<script lang="ts">
  import { onMount } from 'svelte';
  import Welcome from './screens/Welcome.svelte';
  import CreateVault from './screens/CreateVault.svelte';
  import Unlock from './screens/Unlock.svelte';
  import VaultMissing from './screens/VaultMissing.svelte';
  import MainShell from './screens/MainShell.svelte';
  import RecoveryDialog from './components/RecoveryDialog.svelte';
  import ConfirmDialog from './components/ConfirmDialog.svelte';
  import {
    api,
    onCloseBlocked,
    onVaultLocked,
    subscribe,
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
  /** Goes up when a recovery choice replaced the open vault's data: the list loads it. */
  let reloads = $state(0);
  /** "Your changes aren't saved" before a lock or close (US-17 AC 3). */
  let unsaved = $state<{ for: 'lock' | 'close'; busy: boolean; error: string | null } | null>(null);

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

  async function lock(force = false) {
    if (screen.name !== 'main') return;
    try {
      await api.lockVault(force);
    } catch (e) {
      const error = toCommandError(e);
      if (error.code === 'UnsavedChanges') {
        unsaved = { for: 'lock', busy: false, error: null };
        return;
      }
    }
    unsaved = null;
    await refreshStartup();
  }

  async function answerUnsaved(choice: 'copy' | 'anyway' | 'cancel') {
    if (!unsaved) return;
    const action = unsaved.for;
    if (choice === 'cancel') {
      unsaved = null;
      return;
    }
    if (choice === 'copy') {
      unsaved.busy = true;
      unsaved.error = null;
      try {
        const overview = await api.saveCopyAs();
        if (!overview) return; // dialog cancelled: the question stays
        if (screen.name === 'main') screen.overview = overview;
      } catch (e) {
        unsaved.error = toCommandError(e).message;
        return;
      } finally {
        if (unsaved) unsaved.busy = false;
      }
    }
    unsaved = null;
    if (action === 'close') await api.closeApp();
    else await lock(true);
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
    const stopLocked = subscribe(
      onVaultLocked(async (reason) => {
        if (screen.name !== 'main') return;
        unsaved = null;
        await refreshStartup();
        if (reason === 'external') {
          notice = "The vault file changed and couldn't be reloaded. Unlock it again to see the new version.";
        }
      }),
    );
    // Closing the window with unsaved changes (US-17 AC 3).
    const stopClose = subscribe(
      onCloseBlocked(() => {
        unsaved = { for: 'close', busy: false, error: null };
      }),
    );

    return () => {
      removeShortcuts();
      removeActivity();
      stopLocked();
      stopClose();
    };
  });
</script>

<div class="stack">
  {#key screen.name}
    {#if screen.name === 'main'}
      {@const current = screen}
      <div class="layer" in:viewIn out:viewOut>
        <MainShell
          overview={screen.overview}
          {reloads}
          onlock={() => void lock()}
          onoverview={(overview) => (current.overview = overview)}
        />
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
      reloads += 1;
    }}
  />
{/if}

{#if unsaved}
  <ConfirmDialog
    testid="unsaved-dialog"
    title="Your changes aren't saved"
    message={unsaved.for === 'lock'
      ? 'If you lock now, the changes that could not be saved are lost.'
      : 'If you close now, the changes that could not be saved are lost.'}
    busy={unsaved.busy}
    error={unsaved.error}
    actions={[
      { value: 'cancel', label: 'Cancel', testid: 'unsaved-cancel', cancel: true },
      {
        value: 'anyway',
        label: unsaved.for === 'lock' ? 'Lock anyway' : 'Close anyway',
        testid: 'unsaved-anyway',
      },
      { value: 'copy', label: 'Save a copy as…', variant: 'primary', testid: 'unsaved-save-copy' },
    ]}
    onchoose={(choice) => void answerUnsaved(choice)}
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
