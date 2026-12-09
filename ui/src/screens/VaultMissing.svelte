<script lang="ts">
  // US-02 AC 4: the remembered vault file no longer exists.
  import Card from '../components/Card.svelte';
  import Button from '../components/Button.svelte';
  import Logo from '../components/Logo.svelte';

  interface Props {
    displayName: string;
    path: string;
    hasRecovery: boolean;
    notice?: string | null;
    onopenother: () => void;
    oncreatenew: () => void;
    onsaverecovery: () => void;
  }

  let { displayName, path, hasRecovery, notice = null, onopenother, oncreatenew, onsaverecovery }: Props =
    $props();
</script>

<Card testid="screen-vault-missing">
  <header>
    <Logo size={56} />
    <h1>Vault file not found</h1>
    <p>
      FevLock can't find <strong>{displayName}</strong> at
      <span class="path" data-testid="missing-path">{path}</span>. It may have been moved, renamed or deleted.
    </p>
  </header>
  <div class="actions">
    <Button variant="primary" testid="missing-open-other" onclick={onopenother}>Open another vault</Button>
    <Button testid="missing-create-new" onclick={oncreatenew}>Create new vault</Button>
    {#if hasRecovery}
      <Button testid="missing-save-recovery" onclick={onsaverecovery}>Save recovery copy as…</Button>
    {/if}
  </div>
  {#if notice}
    <p class="notice" role="alert" data-testid="missing-error">{notice}</p>
  {/if}
</Card>

<style>
  header {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    text-align: center;
  }

  h1 {
    font-size: var(--text-xl);
    font-weight: 650;
  }

  p {
    color: var(--text-muted);
  }

  strong {
    color: var(--text);
    font-weight: 600;
  }

  .path {
    color: var(--text);
    overflow-wrap: anywhere;
    user-select: text;
  }

  .actions {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .notice {
    color: var(--warning);
    text-align: center;
  }
</style>
