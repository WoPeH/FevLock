<script lang="ts">
  // The add and edit form (US-05, US-07).
  //
  // In edit mode the password starts "unchanged" (US-07 AC 2): the UI does not have
  // it, the field shows fixed dots and the hint "Unchanged", and Save sends
  // `{ kind: 'unchanged' }`. Typing, Generate or the eye turns it into a normal value.
  import { onMount } from 'svelte';
  import Button from './Button.svelte';
  import Icon from './Icon.svelte';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import GeneratorPopover from './GeneratorPopover.svelte';
  import Spinner from './Spinner.svelte';
  import {
    api,
    toCommandError,
    type EntryDetail,
    type EntryInput,
    type GroupInfo,
  } from '../lib/api';

  interface Props {
    mode: 'add' | 'edit';
    /** The entry being edited (edit mode). */
    entry?: EntryDetail | null;
    groups: GroupInfo[];
    /** The group a new entry goes to (US-05 "Fields"). */
    initialGroupId: string;
    busy?: boolean;
    error?: string | null;
    /** `changed` is false when an edit changed nothing (US-07 AC 8). */
    onsave: (input: EntryInput, changed: boolean) => void;
    oncancel: () => void;
  }

  let { mode, entry = null, groups, initialGroupId, busy = false, error = null, onsave, oncancel }: Props =
    $props();

  // The form's starting values. Props are read once: the parent keys this component.
  // svelte-ignore state_referenced_locally
  const initial = {
    title: entry?.title ?? '',
    username: entry?.username ?? '',
    url: entry?.url ?? '',
    notes: entry?.notes ?? '',
    groupId: entry?.groupId ?? initialGroupId,
  };
  // svelte-ignore state_referenced_locally
  const hadPassword = mode === 'edit' && !!entry?.hasPassword;

  let title = $state(initial.title);
  let username = $state(initial.username);
  let url = $state(initial.url);
  let notes = $state(initial.notes);
  let groupId = $state(initial.groupId);

  let passwordState = $state<'unchanged' | 'set'>(hadPassword ? 'unchanged' : 'set');
  let password = $state('');
  /** The stored password once revealed, to tell "revealed" from "changed". */
  let revealedOriginal = '';
  let passwordVisible = $state(false);
  let revealError = $state<string | null>(null);

  let generatorOpen = $state(false);
  let generateButton = $state<HTMLButtonElement>();
  let confirmDiscard = $state(false);
  let titleInput: HTMLInputElement;
  let passwordInput: HTMLInputElement;

  const titleMissing = $derived(title.trim() === '');
  const passwordChanged = $derived(passwordState === 'set' && password !== revealedOriginal);
  const changed = $derived(
    title !== initial.title ||
      username !== initial.username ||
      url !== initial.url ||
      notes !== initial.notes ||
      groupId !== initial.groupId ||
      passwordChanged,
  );

  onMount(() => titleInput.focus());

  // D-06: with the keyboard open and the form scrolled, older Android WebViews (105 on the API 28
  // emulator) scroll the form back up the moment the field being typed in loses focus. A tap on
  // Save, Cancel or another control takes that focus (after the finger lifts, before the click),
  // so the click then landed on whatever had moved under the finger and the tap did nothing.
  // During a press the form keeps the scroll it had when the finger went down.
  let press: { top: number; at: number } | null = null;
  function rememberScroll(event: PointerEvent) {
    press = { top: (event.currentTarget as HTMLElement).scrollTop, at: performance.now() };
  }
  function keepScroll(event: FocusEvent) {
    const form = event.currentTarget as HTMLElement;
    if (press && performance.now() - press.at < 1000 && form.scrollTop !== press.top) form.scrollTop = press.top;
  }
  function pressEnded() {
    press = null;
  }

  /** Esc, Cancel or back: asks only when something changed (US-05 AC 5, US-07 AC 10).
   *  Back while "Discard changes?" is up closes the dialog: keep editing. */
  export function requestCancel() {
    if (confirmDiscard) {
      confirmDiscard = false;
      return;
    }
    if (generatorOpen) {
      generatorOpen = false;
      return;
    }
    if (changed) confirmDiscard = true;
    else oncancel();
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (titleMissing || busy) return;
    onsave(
      {
        groupId,
        title,
        username,
        password: passwordState === 'unchanged' ? { kind: 'unchanged' } : { kind: 'set', value: password },
        url,
        notes,
      },
      mode === 'add' || changed,
    );
  }

  function onPasswordInput() {
    passwordState = 'set';
  }

  async function onEye() {
    if (passwordState === 'set') {
      passwordVisible = !passwordVisible;
      return;
    }
    // US-07 AC 4: fetch the stored password; from now on it is a normal value.
    if (!entry) return;
    try {
      const stored = await api.revealPassword(entry.id);
      revealedOriginal = stored;
      password = stored;
      passwordState = 'set';
      passwordVisible = true;
      revealError = null;
    } catch (e) {
      revealError = toCommandError(e).message;
    }
  }

  function useGenerated(value: string) {
    password = value;
    passwordState = 'set';
    passwordVisible = true;
    generatorOpen = false;
    passwordInput.focus();
  }
</script>

<form
  class="form"
  onsubmit={submit}
  novalidate
  data-testid="entry-form"
  data-mode={mode}
  onpointerdowncapture={rememberScroll}
  onfocusout={keepScroll}
  onclickcapture={pressEnded}
  onpointercancelcapture={pressEnded}
>
  <header>
    <h2>{mode === 'add' ? 'New entry' : 'Edit entry'}</h2>
  </header>

  <div class="fields">
    <div class="field">
      <label for="form-title">Title</label>
      <input
        id="form-title"
        bind:this={titleInput}
        bind:value={title}
        autocomplete="off"
        spellcheck="false"
        aria-required="true"
        data-testid="form-title"
      />
    </div>

    <div class="field">
      <label for="form-username">Username</label>
      <input
        id="form-username"
        bind:value={username}
        autocomplete="off"
        spellcheck="false"
        autocapitalize="off"
        data-testid="form-username"
      />
    </div>

    <div class="field password-field">
      <label for="form-password">Password</label>
      <div class="control">
        <input
          id="form-password"
          bind:this={passwordInput}
          bind:value={password}
          oninput={onPasswordInput}
          type={passwordVisible && passwordState === 'set' ? 'text' : 'password'}
          placeholder={passwordState === 'unchanged' ? '••••••••' : ''}
          autocomplete="off"
          spellcheck="false"
          autocapitalize="off"
          aria-describedby={passwordState === 'unchanged' ? 'form-password-hint' : undefined}
          data-testid="form-password"
          data-state={passwordState}
        />
        <button
          type="button"
          class="icon-btn"
          aria-label={passwordVisible && passwordState === 'set' ? 'Hide password' : 'Show password'}
          aria-pressed={passwordVisible && passwordState === 'set'}
          data-testid="form-password-toggle"
          onclick={() => void onEye()}
        >
          <Icon name={passwordVisible && passwordState === 'set' ? 'eye-off' : 'eye'} />
        </button>
        <button
          type="button"
          class="generate"
          bind:this={generateButton}
          aria-expanded={generatorOpen}
          data-testid="form-generate"
          onclick={() => (generatorOpen = !generatorOpen)}
        >
          <Icon name="dice" size={14} /> Generate
        </button>
      </div>
      {#if passwordState === 'unchanged'}
        <p class="hint" id="form-password-hint" data-testid="form-password-hint">Unchanged</p>
      {/if}
      {#if revealError}
        <p class="error" role="alert">{revealError}</p>
      {/if}
      {#if generatorOpen}
        <GeneratorPopover onuse={useGenerated} onclose={() => (generatorOpen = false)} anchor={generateButton} />
      {/if}
    </div>

    <div class="field">
      <label for="form-url">Website</label>
      <input
        id="form-url"
        bind:value={url}
        type="url"
        inputmode="url"
        placeholder="https://"
        autocomplete="off"
        spellcheck="false"
        autocapitalize="off"
        data-testid="form-url"
      />
    </div>

    <div class="field">
      <label for="form-notes">Notes</label>
      <textarea id="form-notes" bind:value={notes} rows="4" data-testid="form-notes"></textarea>
    </div>

    <div class="field">
      <label for="form-group">Group</label>
      <select id="form-group" bind:value={groupId} data-testid="form-group">
        {#each groups as group (group.id)}
          <option value={group.id}>{group.name}</option>
        {/each}
      </select>
    </div>
  </div>

  {#if error}
    <p class="error" role="alert" data-testid="form-error">{error}</p>
  {/if}

  <footer>
    {#if busy}
      <span class="saving"><Spinner label="Saving…" testid="form-progress" /></span>
    {/if}
    <Button variant="ghost" testid="form-cancel" onclick={requestCancel} disabled={busy}>Cancel</Button>
    <Button variant="primary" type="submit" testid="form-save" disabled={titleMissing || busy}>Save</Button>
  </footer>
</form>

{#if confirmDiscard}
  <ConfirmDialog
    title="Discard changes?"
    message={mode === 'add' ? 'The new entry will not be saved.' : 'Your changes to this entry will be lost.'}
    testid="form-discard-dialog"
    actions={[
      { value: 'keep', label: 'Keep editing', testid: 'form-discard-cancel', cancel: true },
      { value: 'discard', label: 'Discard', variant: 'primary', testid: 'form-discard-confirm' },
    ]}
    onchoose={(choice) => {
      confirmDiscard = false;
      if (choice === 'discard') oncancel();
    }}
  />
{/if}

<style>
  .form {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    height: 100%;
    padding: var(--space-4);
    overflow-y: auto;
    /* On Android the form often scrolls only while the keyboard is open. A scrollbar that
       takes room (a mouse device) keeps its space, so the fields don't narrow (US-16 AC 7). */
    scrollbar-gutter: stable;
  }

  h2 {
    font-size: var(--text-lg);
    font-weight: 600;
  }

  .fields {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .password-field {
    position: relative;
  }

  label {
    color: var(--text-muted);
    font-size: var(--text-sm);
  }

  input,
  textarea,
  select,
  .control {
    border: none;
    border-radius: var(--radius);
    background: var(--bg-raised);
    box-shadow: inset 0 0 0 1px transparent;
    transition: box-shadow var(--dur-fast) var(--ease-out);
  }

  input,
  select,
  textarea {
    width: 100%;
    min-width: 0;
  }

  input,
  select {
    height: var(--control-height);
    padding: 0 var(--space-3);
  }

  textarea {
    padding: var(--space-2) var(--space-3);
    resize: vertical;
  }

  select {
    color: var(--text);
    cursor: pointer;
    transition:
      box-shadow var(--dur-fast) var(--ease-out),
      background-color var(--dur-fast) var(--ease-out);
  }

  /* US-14 AC 6: the Group list is clickable, so it reacts to hover. */
  select:hover {
    background: var(--bg-hover);
  }

  input:focus-visible,
  textarea:focus-visible,
  select:focus-visible,
  .control:focus-within {
    outline: none;
    box-shadow: inset 0 0 0 1px var(--accent);
  }

  .control {
    display: flex;
    align-items: center;
    gap: 2px;
    padding-right: var(--space-1);
  }

  .control input {
    flex: 1;
    min-width: 0;
    background: transparent;
    box-shadow: none;
    font-family: var(--font-mono);
  }

  .control input::placeholder {
    color: var(--text-muted);
    letter-spacing: 0.1em;
  }

  .icon-btn,
  .generate {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-1);
    height: max(28px, var(--touch-target));
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }

  .icon-btn {
    width: max(28px, var(--touch-target));
  }

  .generate {
    padding: 0 var(--space-2);
    font-size: var(--text-sm);
  }

  .icon-btn:hover,
  .generate:hover,
  .generate[aria-expanded='true'] {
    background: var(--bg-hover);
    color: var(--text);
  }

  .hint {
    color: var(--text-muted);
    font-size: var(--text-xs);
  }

  .error {
    color: var(--warning);
    font-size: var(--text-sm);
  }

  footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
    margin-top: auto;
    padding-top: var(--space-2);
  }

  .saving {
    margin-right: auto;
  }
</style>
