<script lang="ts">
  // The save-problem banner above the list (US-17). It says what went wrong in plain
  // words and offers the fitting actions:
  // - write error (AC 1): Retry / Save a copy as…
  // - file moved or deleted (AC 5): Save it here again / Save a copy as…; for a picker file
  //   FevLock can no longer write (Android 10 and later, US-18 AC 11): Save it again…
  // - changed outside FevLock (AC 6): Resolve… (opens the conflict dialog)
  // - changed outside FevLock, nothing unsaved (AC 7): Reload
  // - Android, a new vault (US-16 AC 13): "stored only on this phone", Save a copy
  import { slide } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import Button from './Button.svelte';
  import Icon from './Icon.svelte';
  import type { SaveProblem } from '../lib/api';

  interface Props {
    problem: SaveProblem | null;
    externalChange: boolean;
    busy?: boolean;
    error?: string | null;
    onretry: () => void;
    onforcesave: () => void;
    onsaveagain?: () => void;
    onsavecopy: () => void;
    onresolve: () => void;
    onreload: () => void;
    ondismissexternal: () => void;
    storedOnlyHere?: boolean;
    onbackup?: () => void;
    ondismissstored?: () => void;
  }

  let {
    problem,
    externalChange,
    busy = false,
    error = null,
    onretry,
    onforcesave,
    onsaveagain,
    onsavecopy,
    onresolve,
    onreload,
    ondismissexternal,
    storedOnlyHere = false,
    onbackup,
    ondismissstored,
  }: Props = $props();
</script>

{#if problem}
  <div class="banner" role="alert" data-testid="save-banner" data-kind={problem.kind} transition:slide={{ duration: 180, easing: cubicOut }}>
    <Icon name="warning" />
    <div class="text">
      <p class="message" data-testid="save-banner-message">{problem.message}</p>
      {#if error}<p class="error" data-testid="save-banner-error">{error}</p>{/if}
    </div>
    <div class="actions">
      {#if problem.kind === 'io'}
        <Button variant="secondary" testid="save-banner-retry" disabled={busy} onclick={onretry}>Retry</Button>
      {:else if problem.kind === 'missing' && problem.canSaveHere}
        <Button variant="secondary" testid="save-banner-save-here" disabled={busy} onclick={onforcesave}>
          Save it here again
        </Button>
      {:else if problem.kind === 'missing'}
        <Button variant="secondary" testid="save-banner-save-again" disabled={busy} onclick={() => onsaveagain?.()}>
          Save it again…
        </Button>
      {:else}
        <Button variant="secondary" testid="save-banner-resolve" disabled={busy} onclick={onresolve}>Resolve…</Button>
      {/if}
      {#if problem.kind !== 'conflict'}
        <Button variant="ghost" testid="save-banner-save-copy" disabled={busy} onclick={onsavecopy}>
          Save a copy as…
        </Button>
      {/if}
    </div>
  </div>
{:else if externalChange}
  <div class="banner info" role="status" data-testid="external-change-banner" transition:slide={{ duration: 180, easing: cubicOut }}>
    <Icon name="refresh" />
    <div class="text">
      <p class="message">Vault changed outside FevLock</p>
      {#if error}<p class="error" data-testid="save-banner-error">{error}</p>{/if}
    </div>
    <div class="actions">
      <Button variant="secondary" testid="external-change-reload" disabled={busy} onclick={onreload}>Reload</Button>
      <button type="button" class="dismiss" aria-label="Dismiss" data-testid="external-change-dismiss" onclick={ondismissexternal}>
        <Icon name="close" size={14} />
      </button>
    </div>
  </div>
{:else if storedOnlyHere}
  <div class="banner info" role="status" data-testid="stored-here-banner" transition:slide={{ duration: 180, easing: cubicOut }}>
    <Icon name="phone" />
    <div class="text">
      <p class="message">This vault is stored only on this phone. Use <strong>Save a copy</strong> to keep a backup.</p>
    </div>
    <div class="actions">
      <Button variant="secondary" testid="stored-here-save-copy" onclick={() => onbackup?.()}>Save a copy</Button>
      <Button variant="ghost" testid="stored-here-dismiss" onclick={() => ondismissstored?.()}>Dismiss</Button>
    </div>
  </div>
{/if}

<style>
  .banner {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    margin: 0 var(--space-3) var(--space-2);
    padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
    border-radius: var(--radius);
    background: var(--bg-raised);
    box-shadow: inset 3px 0 0 var(--warning);
    color: var(--warning);
  }

  .banner.info {
    box-shadow: inset 3px 0 0 var(--accent);
    color: var(--text);
  }

  .text {
    flex: 1;
    min-width: 0;
  }

  .message {
    color: var(--text);
  }

  .error {
    color: var(--warning);
    font-size: var(--text-sm);
  }

  .actions {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }

  .dismiss {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }

  .dismiss:hover {
    background: var(--bg-hover);
    color: var(--text);
  }
</style>
