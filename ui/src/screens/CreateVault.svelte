<script lang="ts">
  // US-01: create a new vault protected by a master password.
  import { onMount, tick } from 'svelte';
  import Card from '../components/Card.svelte';
  import Button from '../components/Button.svelte';
  import PasswordField from '../components/PasswordField.svelte';
  import StrengthMeter from '../components/StrengthMeter.svelte';
  import Spinner from '../components/Spinner.svelte';
  import ConfirmDialog from '../components/ConfirmDialog.svelte';
  import { api, type StrengthReport, type VaultOverview } from '../lib/api';
  import { isAndroid } from '../lib/platform';

  const MIN_LENGTH = 8;
  const STRENGTH_DEBOUNCE_MS = 150;

  interface Props {
    oncreated: (overview: VaultOverview) => void;
    oncancel: () => void;
  }

  let { oncreated, oncancel }: Props = $props();

  let name = $state('');
  let path = $state('');
  let password = $state('');
  let confirm = $state('');
  let report = $state<StrengthReport | null>(null);
  let busy = $state(false);
  let error = $state<string | null>(null);
  let askOverwrite = $state(false);
  let nameInput: HTMLInputElement;

  const length = $derived([...password].length);
  const tooShort = $derived(length > 0 && length < MIN_LENGTH);
  const mismatch = $derived(confirm.length > 0 && password !== confirm);
  const weak = $derived(!tooShort && length > 0 && report?.strength === 'Weak');
  const canCreate = $derived(
    name.trim().length > 0 &&
      (isAndroid || path.length > 0) &&
      length >= MIN_LENGTH &&
      password === confirm &&
      !busy,
  );

  onMount(() => nameInput.focus());

  // Strength check in Rust with a 150 ms debounce (TD-04). Late answers are ignored.
  let strengthSeq = 0;
  $effect(() => {
    const value = password;
    const seq = ++strengthSeq;
    if (value.length === 0) {
      report = null;
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const result = await api.checkStrength(value);
        if (seq === strengthSeq) report = result;
      } catch {
        // The meter is advisory; keep the last value.
      }
    }, STRENGTH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  });

  async function chooseLocation() {
    error = null;
    try {
      const picked = await api.chooseNewVaultPath(name.trim() || 'Vault');
      if (picked) path = picked;
    } catch (e) {
      error = (e as { message: string }).message;
    }
  }

  async function create(overwrite: boolean) {
    if (!canCreate && !overwrite) return;
    busy = true;
    error = null;
    try {
      // On Android the vault goes to app-private storage (US-16 AC 10).
      const overview = await api.createVault({
        name: name.trim(),
        path: isAndroid ? null : path,
        password,
        overwrite,
      });
      // Drop the master password from UI state as soon as Rust has it (TD-03).
      password = '';
      confirm = '';
      oncreated(overview);
    } catch (e) {
      const err = e as { code: string; message: string };
      busy = false;
      if (err.code === 'FileExists') {
        askOverwrite = true;
      } else {
        error = err.message;
      }
    }
  }

  async function onOverwriteChoice(choice: 'replace' | 'cancel') {
    askOverwrite = false;
    if (choice === 'replace') {
      await create(true);
    } else {
      await tick();
      nameInput.focus();
    }
  }

  function onsubmit(event: SubmitEvent) {
    event.preventDefault();
    if (canCreate) void create(false);
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && !busy && !askOverwrite) oncancel();
  }

  const fileName = $derived(path.split(/[\\/]/).pop() ?? '');
</script>

<svelte:window {onkeydown} />

<Card testid="screen-create">
  <header>
    <h1>Create a new vault</h1>
    <p>Your vault is one encrypted file. Only your master password can open it.</p>
  </header>

  <form {onsubmit} novalidate>
    <div class="field">
      <label for="create-name">Vault name</label>
      <input
        id="create-name"
        bind:this={nameInput}
        bind:value={name}
        placeholder="Personal"
        maxlength="64"
        autocomplete="off"
        disabled={busy}
        data-testid="create-name"
      />
    </div>

    {#if isAndroid}
      <p class="stored-here" data-testid="create-stored-here">
        The vault is stored on this phone, inside FevLock.
      </p>
    {:else}
    <div class="field">
      <span class="label" id="create-location-label">Location</span>
      <div class="location">
        <span class="path" class:empty={!path} title={path} data-testid="create-path">
          {path ? fileName : 'No location chosen'}
        </span>
        <Button
          testid="create-choose-location"
          disabled={busy}
          aria-describedby="create-location-label"
          onclick={chooseLocation}
        >
          Choose…
        </Button>
      </div>
    </div>
    {/if}

    <PasswordField
      id="create-password"
      label="Master password"
      bind:value={password}
      autocomplete="new-password"
      testid="create-password"
      disabled={busy}
      invalid={tooShort}
      describedby="create-length-hint"
    />
    <StrengthMeter {report} />
    <p class="hint" class:problem={tooShort} id="create-length-hint" data-testid="create-length-hint">
      At least {MIN_LENGTH} characters
    </p>
    {#if weak}
      <p class="hint problem" data-testid="create-weak-warning">
        This password is weak. You can still use it, but a longer one is much safer.
      </p>
    {/if}

    <PasswordField
      id="create-confirm"
      label="Repeat master password"
      bind:value={confirm}
      autocomplete="new-password"
      testid="create-confirm"
      disabled={busy}
      invalid={mismatch}
      describedby="create-mismatch"
    />
    {#if mismatch}
      <p class="hint problem" id="create-mismatch" role="alert" data-testid="create-mismatch">
        Passwords don't match
      </p>
    {/if}

    {#if error}
      <p class="error" role="alert" data-testid="create-error">{error}</p>
    {/if}

    <div class="actions">
      <Button variant="ghost" testid="create-cancel" disabled={busy} onclick={oncancel}>Back</Button>
      {#if busy}
        <Spinner label="Creating vault…" testid="create-progress" />
      {/if}
      <Button variant="primary" type="submit" testid="create-submit" disabled={!canCreate}>Create</Button>
    </div>
  </form>
</Card>

{#if askOverwrite}
  <ConfirmDialog
    testid="create-overwrite-dialog"
    title="Replace existing file?"
    message="A file named {fileName} already exists. Replacing it deletes its contents."
    actions={[
      { value: 'cancel', label: 'Cancel', testid: 'create-overwrite-cancel', cancel: true },
      { value: 'replace', label: 'Replace', variant: 'primary', testid: 'create-overwrite-confirm' },
    ]}
    onchoose={onOverwriteChoice}
  />
{/if}

<style>
  header {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  h1 {
    font-size: var(--text-xl);
    font-weight: 650;
  }

  header p {
    color: var(--text-muted);
  }

  form {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  label,
  .label {
    color: var(--text-muted);
    font-size: var(--text-sm);
  }

  input {
    height: var(--control-height);
    padding: 0 var(--space-3);
    border: none;
    border-radius: var(--radius);
    background: var(--bg-raised);
    box-shadow: inset 0 0 0 1px transparent;
  }

  input:focus-visible {
    outline: none;
    box-shadow: inset 0 0 0 1px var(--accent);
  }

  .stored-here {
    color: var(--text-muted);
    font-size: var(--text-sm);
  }

  .location {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .path {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .path.empty {
    color: var(--text-muted);
  }

  .hint {
    margin-top: calc(-1 * var(--space-2));
    color: var(--text-muted);
    font-size: var(--text-sm);
  }

  .hint.problem,
  .error {
    color: var(--warning);
  }

  .actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    margin-top: var(--space-2);
  }
</style>
