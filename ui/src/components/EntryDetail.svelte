<script lang="ts">
  // The details panel (US-06). The password is shown as a fixed number of dots, so its
  // length is not revealed (AC 3); it is fetched from Rust only when the eye is
  // clicked (AC 4, TD-03). The parent keys this component by entry id, so a revealed
  // password is dropped when another entry is selected, the panel closes or the vault
  // locks.
  import { onDestroy } from 'svelte';
  import Button from './Button.svelte';
  import Icon from './Icon.svelte';
  import { api, toCommandError, type EntryDetail } from '../lib/api';
  import { avatarColour, avatarLetter } from '../lib/avatar';
  import { fullTime } from '../lib/time';
  import { popHeart } from '../lib/motion';

  const DOTS = '••••••••';

  interface Props {
    entry: EntryDetail;
    groupName: string;
    onedit: () => void;
    ondelete: () => void;
    /** The heart (US-13): the wanted state. */
    onfavorite: (favorite: boolean) => void;
    onclose: () => void;
    oncopied: (what: 'username' | 'password') => void;
    onerror: (message: string) => void;
    /**
     * A full screen on the phone (US-16 AC 3): a back arrow instead of ×, and large copy
     * buttons, since copying is the main thing people do there.
     */
    screen?: boolean;
  }

  let { entry, groupName, onedit, ondelete, onfavorite, onclose, oncopied, onerror, screen = false }: Props =
    $props();

  let revealed = $state<string | null>(null);
  let copied = $state<'username' | 'password' | null>(null);
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;

  onDestroy(() => {
    clearTimeout(copiedTimer);
    revealed = null;
  });

  async function toggleReveal() {
    if (revealed !== null) {
      revealed = null;
      return;
    }
    try {
      revealed = await api.revealPassword(entry.id);
    } catch (e) {
      onerror(toCommandError(e).message);
    }
  }

  async function copy(what: 'username' | 'password') {
    try {
      await (what === 'username' ? api.copyUsername(entry.id) : api.copyPassword(entry.id));
      copied = what;
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => (copied = null), 1000);
      oncopied(what);
    } catch (e) {
      onerror(toCommandError(e).message);
    }
  }

  async function openUrl() {
    try {
      await api.openEntryUrl(entry.id);
    } catch (e) {
      onerror(toCommandError(e).message);
    }
  }
</script>

<section class="detail" aria-labelledby="detail-title" data-testid="entry-detail" data-entry-id={entry.id}>
  <header class:screen>
    {#if screen}
      <button type="button" class="icon-btn back" aria-label="Back" data-testid="detail-back" onclick={onclose}>
        <Icon name="back" size={20} />
      </button>
    {/if}
    <span class="avatar" style:background={avatarColour(entry.title)} aria-hidden="true" data-testid="detail-avatar">
      {avatarLetter(entry.title)}
    </span>
    <h2 id="detail-title" data-testid="detail-title">{entry.title}</h2>
    <div class="actions">
      <button
        type="button"
        class="icon-btn heart"
        class:on={entry.favorite}
        aria-pressed={entry.favorite}
        aria-label={entry.favorite ? 'Remove from favorites' : 'Add to favorites'}
        title={entry.favorite ? 'Remove from favorites' : 'Add to favorites'}
        data-testid="detail-favorite"
        data-favorite={entry.favorite}
        onclick={(event) => {
          if (!entry.favorite) popHeart(event.currentTarget);
          onfavorite(!entry.favorite);
        }}
      >
        <Icon name="heart" filled={entry.favorite} />
      </button>
      <button type="button" class="icon-btn" title="Edit (Ctrl+E)" aria-label="Edit" data-testid="detail-edit" onclick={onedit}>
        <Icon name="edit" />
      </button>
      <button type="button" class="icon-btn" title="Delete" aria-label="Delete" data-testid="detail-delete" onclick={ondelete}>
        <Icon name="trash" />
      </button>
      {#if !screen}
        <button type="button" class="icon-btn" title="Close (Esc)" aria-label="Close" data-testid="detail-close" onclick={onclose}>
          <Icon name="close" />
        </button>
      {/if}
    </div>
  </header>

  <dl>
    {#if entry.username}
      <div class="field" data-testid="detail-username-field">
        <dt>Username</dt>
        <dd>
          <span class="value" data-testid="detail-username">{entry.username}</span>
          <button
            type="button"
            class="icon-btn"
            class:done={copied === 'username'}
            aria-label={copied === 'username' ? 'Username copied' : 'Copy username'}
            title="Copy username (Ctrl+B)"
            data-testid="detail-copy-username"
            data-copied={copied === 'username'}
            onclick={() => void copy('username')}
          >
            <Icon name={copied === 'username' ? 'check' : 'copy'} />
          </button>
        </dd>
      </div>
    {/if}

    {#if entry.hasPassword}
      <div class="field" data-testid="detail-password-field">
        <dt>Password</dt>
        <dd>
          <span class="value password" class:masked={revealed === null} data-testid="detail-password">
            {revealed ?? DOTS}
          </span>
          <button
            type="button"
            class="icon-btn"
            aria-label={revealed === null ? 'Show password' : 'Hide password'}
            aria-pressed={revealed !== null}
            data-testid="detail-reveal"
            onclick={() => void toggleReveal()}
          >
            <Icon name={revealed === null ? 'eye' : 'eye-off'} />
          </button>
          <button
            type="button"
            class="icon-btn"
            class:done={copied === 'password'}
            aria-label={copied === 'password' ? 'Password copied' : 'Copy password'}
            title="Copy password (Ctrl+C)"
            data-testid="detail-copy-password"
            data-copied={copied === 'password'}
            onclick={() => void copy('password')}
          >
            <Icon name={copied === 'password' ? 'check' : 'copy'} />
          </button>
        </dd>
      </div>
    {/if}

    {#if entry.url}
      <div class="field" data-testid="detail-url-field">
        <dt>Website</dt>
        <dd>
          <button type="button" class="link" title="Open in browser" data-testid="detail-url" onclick={() => void openUrl()}>
            <span class="value">{entry.url}</span>
            <Icon name="link" size={14} />
          </button>
        </dd>
      </div>
    {/if}

    {#if entry.notes}
      <div class="field" data-testid="detail-notes-field">
        <dt>Notes</dt>
        <dd><p class="notes" data-testid="detail-notes">{entry.notes}</p></dd>
      </div>
    {/if}

    <div class="field">
      <dt>Group</dt>
      <dd><span class="value" data-testid="detail-group">{groupName}</span></dd>
    </div>
  </dl>

  {#if screen && (entry.username || entry.hasPassword)}
    <div class="copy-buttons">
      {#if entry.username}
        <Button
          testid="detail-copy-username-large"
          data-copied={copied === 'username'}
          onclick={() => void copy('username')}
        >
          <Icon name={copied === 'username' ? 'check' : 'user'} /> Copy username
        </Button>
      {/if}
      {#if entry.hasPassword}
        <Button
          variant="primary"
          testid="detail-copy-password-large"
          data-copied={copied === 'password'}
          onclick={() => void copy('password')}
        >
          <Icon name={copied === 'password' ? 'check' : 'key'} /> Copy password
        </Button>
      {/if}
    </div>
  {/if}

  <footer>
    <span data-testid="detail-modified">Modified {fullTime(entry.modified)}</span>
    <span data-testid="detail-created">Created {fullTime(entry.created)}</span>
  </footer>
</section>

<style>
  .detail {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    height: 100%;
    padding: var(--space-4);
    overflow-y: auto;
  }

  header {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }

  .avatar {
    display: grid;
    flex: none;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: var(--radius);
    color: var(--text);
    font-size: var(--text-lg);
    font-weight: 600;
  }

  h2 {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: var(--text-lg);
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .actions {
    display: flex;
    gap: 2px;
  }

  dl {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin: 0;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  dt {
    color: var(--text-muted);
    font-size: var(--text-sm);
  }

  dd {
    display: flex;
    align-items: center;
    gap: 2px;
    min-height: 32px;
    margin: 0;
  }

  .value {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    user-select: text;
  }

  .password {
    font-family: var(--font-mono);
  }

  .password.masked {
    letter-spacing: 0.1em;
    user-select: none;
  }

  .notes {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
  }

  .icon-btn,
  .link {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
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
    justify-content: center;
    width: var(--icon-button);
    height: var(--icon-button);
  }

  /* Full screen (phone): back and the actions on top, the avatar and title below, so a
     long title has the whole width. */
  header.screen {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    row-gap: var(--space-3);
  }

  header.screen .back {
    grid-area: 1 / 1;
    margin-left: calc(-1 * var(--space-2));
  }

  header.screen .actions {
    grid-area: 1 / 3;
  }

  header.screen .avatar {
    grid-area: 2 / 1;
  }

  header.screen h2 {
    grid-area: 2 / 2 / 3 / 4;
  }

  .copy-buttons {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .icon-btn:hover,
  .link:hover {
    background: var(--bg-hover);
    color: var(--text);
  }

  .icon-btn.done,
  .heart.on {
    color: var(--text);
  }

  /* US-13 AC 6: a 48 × 48 touch target without changing the layout. Always in the Android
     app (D-02). */
  @media (pointer: coarse) {
    .heart {
      position: relative;
    }

    .heart::after {
      content: '';
      position: absolute;
      inset: -8px;
    }
  }

  :global(html.android) .heart {
    position: relative;
  }

  :global(html.android) .heart::after {
    content: '';
    position: absolute;
    inset: -8px;
  }

  .link {
    flex: 1;
    min-width: 0;
    gap: var(--space-2);
    height: 32px;
    margin-left: calc(-1 * var(--space-2));
    padding: 0 var(--space-2);
    color: var(--text);
    text-align: left;
  }

  footer {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-top: auto;
    color: var(--text-muted);
    font-size: var(--text-xs);
  }
</style>
