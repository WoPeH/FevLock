<script lang="ts">
  // US-02: unlock the remembered vault with the master password.
  import { onMount, tick } from 'svelte';
  import Card from '../components/Card.svelte';
  import Button from '../components/Button.svelte';
  import Logo from '../components/Logo.svelte';
  import PasswordField from '../components/PasswordField.svelte';
  import Spinner from '../components/Spinner.svelte';
  import KdfBench from '../components/KdfBench.svelte';
  import { api, type UnlockResult } from '../lib/api';
  import { isAndroid, kdfBenchEnabled } from '../lib/platform';
  import { toasts } from '../lib/toasts.svelte';

  interface Props {
    displayName: string;
    notice?: string | null;
    onunlocked: (result: UnlockResult) => void;
    onopenother: () => void;
    oncreatenew: () => void;
  }

  let { displayName, notice = null, onunlocked, onopenother, oncreatenew }: Props = $props();

  let password = $state('');
  let busy = $state(false);
  let error = $state<string | null>(null);
  let shaking = $state(false);
  let input = $state<HTMLInputElement>();

  onMount(() => input?.focus());

  async function onsubmit(event: SubmitEvent) {
    event.preventDefault();
    if (!password || busy) return;
    busy = true;
    error = null;
    const attempt = password;
    const started = performance.now();
    try {
      const result = await api.unlockVault(attempt);
      password = '';
      if (kdfBenchEnabled) {
        const seconds = ((performance.now() - started) / 1000).toFixed(2);
        toasts.show({ kind: 'info', message: `Unlocked in ${seconds} s`, duration: 8000 });
      }
      onunlocked(result);
    } catch (e) {
      const err = e as { code: string; message: string };
      busy = false;
      error = err.message;
      // Wrong password: shake, show the message, clear and refocus (US-02 AC 3).
      password = '';
      if (err.code === 'WrongPassword') {
        shaking = false;
        await tick();
        shaking = true;
      }
      await tick();
      input?.focus();
    }
  }
</script>

<Card testid="screen-unlock">
  <header>
    <Logo size={56} />
    <h1 data-testid="unlock-vault-name">{displayName}</h1>
    <p>Enter your master password to unlock this vault.</p>
  </header>

  <form {onsubmit}>
    <div class="password" class:shake={shaking} onanimationend={() => (shaking = false)}>
      <PasswordField
        id="unlock-password"
        label="Master password"
        bind:value={password}
        bind:input
        autocomplete="current-password"
        testid="unlock-password"
        disabled={busy}
        invalid={error !== null}
        describedby="unlock-error"
      />
    </div>

    <div class="status" aria-live="polite">
      {#if busy}
        <Spinner label="Unlocking…" testid="unlock-progress" />
      {:else if error}
        <p class="error" id="unlock-error" role="alert" data-testid="unlock-error">{error}</p>
      {:else if notice}
        <p class="error" role="alert" data-testid="unlock-notice">{notice}</p>
      {/if}
    </div>

    <Button variant="primary" type="submit" testid="unlock-submit" disabled={busy || !password}>
      Unlock
    </Button>
  </form>

  <footer>
    {#if !isAndroid}
      <Button variant="link" testid="unlock-open-other" disabled={busy} onclick={onopenother}>
        Open another vault
      </Button>
    {/if}
    <Button variant="link" testid="unlock-create-new" disabled={busy} onclick={oncreatenew}>
      Create new vault
    </Button>
  </footer>
  {#if kdfBenchEnabled}
    <KdfBench />
  {/if}
</Card>

<style>
  header {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    text-align: center;
  }

  h1 {
    font-size: var(--text-xl);
    font-weight: 650;
    overflow-wrap: anywhere;
  }

  header p {
    color: var(--text-muted);
  }

  form {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  .status {
    min-height: 20px;
  }

  .error {
    color: var(--warning);
  }

  footer {
    display: flex;
    justify-content: space-between;
  }
</style>
