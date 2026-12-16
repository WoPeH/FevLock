<script lang="ts">
  // "Vaults on this phone" (Android, US-18 AC 1–8): the vaults in app storage other than
  // the remembered one, newest first, and Browse files… for the system picker.
  import { onMount } from 'svelte';
  import Button from '../components/Button.svelte';
  import { api, BACK_EVENT, type PhoneVault } from '../lib/api';
  import { avatarColour, avatarLetter } from '../lib/avatar';
  import { relativeTime } from '../lib/time';

  interface Props {
    vaults: PhoneVault[];
    notice?: string | null;
    onchoose: (fileName: string) => void;
    onbrowse: () => void;
    oncancel: () => void;
  }

  let { vaults, notice = null, onchoose, onbrowse, oncancel }: Props = $props();

  const now = Date.now();

  // Back returns to the screen before (AC 8): while this screen is up, MainActivity hands
  // the back gesture to the page instead of moving the app to the background. The second
  // call waits for the first, so Android can't get them in the wrong order.
  onMount(() => {
    const onBack = () => oncancel();
    window.addEventListener(BACK_EVENT, onBack);
    const told = api.setBackLayers(true).catch(() => {});
    return () => {
      window.removeEventListener(BACK_EVENT, onBack);
      void told.then(() => api.setBackLayers(false)).catch(() => {});
    };
  });
</script>

<div class="screen" data-testid="screen-phone-vaults">
  <header class="appbar">
    <h1>Vaults on this phone</h1>
    <Button variant="ghost" testid="phone-vaults-cancel" onclick={oncancel}>Cancel</Button>
  </header>

  <ul class="rows">
    {#each vaults as vault (vault.fileName)}
      <li>
        <button
          type="button"
          class="row"
          data-testid="phone-vault-row"
          data-file-name={vault.fileName}
          onclick={() => onchoose(vault.fileName)}
        >
          <span class="avatar" style:background={avatarColour(vault.displayName)} aria-hidden="true">
            {avatarLetter(vault.displayName)}
          </span>
          <span class="name" data-testid="phone-vault-name">{vault.displayName}</span>
          <span class="changed" data-testid="phone-vault-changed">{relativeTime(vault.changedAt, now)}</span>
        </button>
      </li>
    {/each}
  </ul>

  <footer>
    {#if notice}
      <p class="notice" role="alert" data-testid="phone-vaults-error">{notice}</p>
    {/if}
    <Button testid="phone-vaults-browse" onclick={onbrowse}>Browse files…</Button>
  </footer>
</div>

<style>
  /* The look of the phone's entry list (US-18 UI notes). */
  .screen {
    display: flex;
    flex-direction: column;
    height: 100%;
    background: var(--bg-app);
  }

  .appbar {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    height: var(--appbar-height);
    padding: 0 var(--space-2) 0 var(--space-4);
  }

  h1 {
    overflow: hidden;
    font-size: var(--text-xl);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .appbar :global(.btn) {
    min-height: 48px;
  }

  .rows {
    flex: 1;
    min-height: 0;
    margin: 0;
    padding: 0 var(--space-3);
    overflow-y: auto;
    list-style: none;
  }

  .row {
    display: grid;
    grid-template-columns: 32px minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
    height: 56px;
    padding: 0 var(--space-3);
    border: none;
    border-radius: var(--radius);
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: left;
    transition: background-color var(--dur-fast) var(--ease-out);
  }

  .row:active {
    background: var(--bg-panel);
  }

  .avatar {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: var(--radius);
    font-weight: 600;
  }

  .name {
    overflow: hidden;
    font-weight: 550;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .changed {
    color: var(--text-muted);
    font-size: var(--text-sm);
  }

  footer {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4) var(--space-4);
  }

  footer :global(.btn) {
    width: 100%;
    min-height: 48px;
  }

  .notice {
    color: var(--warning);
  }
</style>
