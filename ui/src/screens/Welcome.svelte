<script lang="ts">
  // US-01 AC 1: first start, no vault remembered.
  import Card from '../components/Card.svelte';
  import Button from '../components/Button.svelte';
  import Logo from '../components/Logo.svelte';
  import KdfBench from '../components/KdfBench.svelte';
  import { isAndroid, kdfBenchEnabled } from '../lib/platform';

  interface Props {
    notice?: string | null;
    oncreate: () => void;
    onopen: () => void;
  }

  let { notice = null, oncreate, onopen }: Props = $props();
</script>

<Card testid="screen-welcome">
  <header>
    <Logo size={56} />
    <h1>Welcome to FevLock</h1>
    <p>Keep your passwords in one encrypted file, protected by a master password.</p>
  </header>
  <div class="actions">
    <Button variant="primary" testid="welcome-create" onclick={oncreate}>Create new vault</Button>
    <!-- Android: opening a vault file needs the system file picker (US-16 AC 11), later. -->
    {#if !isAndroid}
      <Button testid="welcome-open" onclick={onopen}>Open existing vault</Button>
    {/if}
  </div>
  {#if notice}
    <p class="notice" role="alert" data-testid="welcome-error">{notice}</p>
  {/if}
  {#if kdfBenchEnabled}
    <KdfBench />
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

  .actions {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin-top: var(--space-2);
  }

  .notice {
    color: var(--warning);
    text-align: center;
  }
</style>
