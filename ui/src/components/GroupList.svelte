<script lang="ts">
  // The groups in the sidebar (US-12): default group first, then A–Z, each with its
  // entry count (AC 2). "+ New group" and rename use the same inline name field
  // (AC 3, AC 4): Enter saves, Esc cancels, clicking away saves what was typed (or
  // cancels if nothing changed). Rust checks the name rules (TD-04); its message shows
  // under the field.
  import Icon from './Icon.svelte';
  import type { GroupInfo } from '../lib/api';
  import { toasts } from '../lib/toasts.svelte';
  import { entryDrag } from '../lib/entryDrag.svelte';
  import { longPress } from '../lib/longPress';

  interface Props {
    groups: GroupInfo[];
    /** The group shown in the list, if the view is a group. */
    activeId: string | null;
    onselect: (id: string) => void;
    /** Resolves to an error message, or `null` when it was saved. */
    oncreate: (name: string) => Promise<string | null>;
    onrename: (id: string, name: string) => Promise<string | null>;
    oncontextmenu: (id: string, x: number, y: number) => void;
    /** Phone (US-16): a long-press opens the menu; no double-tap rename. */
    touch?: boolean;
  }

  let { groups, activeId, onselect, oncreate, onrename, oncontextmenu, touch = false }: Props = $props();

  /** `id: null` is a new group. */
  let editing = $state<{ id: string | null } | null>(null);
  let draft = $state('');
  let error = $state<string | null>(null);
  let busy = $state(false);

  export function startNew() {
    editing = { id: null };
    draft = '';
    error = null;
  }

  /** Double-click or right-click → Rename (AC 4). */
  export function startRename(id: string) {
    const group = groups.find((g) => g.id === id);
    if (!group) return;
    editing = { id };
    draft = group.name;
    error = null;
  }

  function cancel() {
    editing = null;
    error = null;
  }

  async function submit(fromBlur: boolean) {
    if (!editing || busy) return;
    const target = editing;
    const original = target.id === null ? '' : (groups.find((g) => g.id === target.id)?.name ?? '');
    // Nothing to save: clicking away just closes the field; Enter on an unchanged
    // name too. An empty new name on Enter goes to Rust for its message.
    if (draft.trim() === original || (fromBlur && draft.trim() === '')) {
      cancel();
      return;
    }
    busy = true;
    const message = target.id === null ? await oncreate(draft) : await onrename(target.id, draft);
    busy = false;
    if (editing !== target) return;
    if (message === null) {
      cancel();
    } else if (fromBlur) {
      // The field has lost focus; don't keep a half-finished edit around.
      cancel();
      toasts.show({ kind: 'error', message, duration: 4000 });
    } else {
      error = message;
    }
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === 'Enter') {
      event.preventDefault();
      void submit(false);
    } else if (event.key === 'Escape') {
      // Only this field; the window's Esc (close the panel, clear search) must not run.
      event.preventDefault();
      event.stopPropagation();
      cancel();
    }
  }

  function focusAndSelect(node: HTMLInputElement) {
    node.focus();
    node.select();
  }
</script>

{#snippet nameField(label: string)}
  <div class="field">
    <input
      type="text"
      aria-label={label}
      aria-invalid={error ? 'true' : undefined}
      aria-describedby={error ? 'group-name-error' : undefined}
      autocomplete="off"
      spellcheck="false"
      data-testid="group-name-input"
      bind:value={draft}
      readonly={busy}
      oninput={() => (error = null)}
      {onkeydown}
      onblur={() => void submit(true)}
      use:focusAndSelect
    />
    {#if error}
      <p class="error" id="group-name-error" role="alert" data-testid="group-name-error">{error}</p>
    {/if}
  </div>
{/snippet}

<ul class="groups" aria-label="Groups">
  {#each groups as group (group.id)}
    {@const active = group.id === activeId}
    <li>
      {#if editing?.id === group.id}
        {@render nameField(`Rename group ${group.name}`)}
      {:else}
        <button
          class="item"
          class:active
          aria-current={active ? 'page' : undefined}
          tabindex={active ? 0 : -1}
          data-nav-item
          title={group.isDefault ? 'Default group' : undefined}
          data-testid="sidebar-group"
          data-group-id={group.id}
          data-default={group.isDefault}
          data-drop-group={group.id}
          class:drop-target={entryDrag.over === group.id}
          onclick={() => onselect(group.id)}
          ondblclick={() => {
            if (!touch) startRename(group.id);
          }}
          oncontextmenu={(event) => {
            event.preventDefault();
            oncontextmenu(group.id, event.clientX, event.clientY);
          }}
          use:longPress={{ enabled: touch, onlongpress: (x, y) => oncontextmenu(group.id, x, y) }}
        >
          <span class="name">{group.name}</span>
          <span class="count">{group.entryCount}</span>
        </button>
      {/if}
    </li>
  {/each}
  <li>
    {#if editing?.id === null}
      {@render nameField('New group name')}
    {:else}
      <button class="item new" data-testid="sidebar-new-group" onclick={startNew}>
        <span class="new-label"><Icon name="plus" size={14} /> New group</span>
      </button>
    {/if}
  </li>
</ul>

<style>
  .groups {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .item {
    /* Above the sidebar's gliding highlight. */
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    height: 32px;
    padding: 0 var(--space-3);
    border: none;
    border-radius: var(--radius);
    background: transparent;
    color: var(--text-muted);
    text-align: left;
    cursor: pointer;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }

  .item:hover {
    background: var(--bg-hover);
    color: var(--text);
  }

  /* The background comes from the sidebar's gliding highlight (MainShell). */
  .item.active {
    color: var(--text);
  }

  .item.active:hover {
    background: transparent;
  }

  /* An entry dragged over this group would move here (US-12 AC 9). */
  .item.drop-target {
    background: var(--accent-soft);
    color: var(--text);
    box-shadow: inset 0 0 0 1px var(--accent);
  }

  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .count {
    color: var(--text-muted);
    font-size: var(--text-xs);
  }

  .new-label {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  input {
    width: 100%;
    height: 32px;
    padding: 0 var(--space-3);
    border: none;
    border-radius: var(--radius);
    background: var(--bg-raised);
    box-shadow: inset 0 0 0 1px var(--accent);
  }

  input[aria-invalid='true'] {
    box-shadow: inset 0 0 0 1px var(--warning);
  }

  input:focus-visible {
    outline: none;
  }

  .error {
    margin: 0;
    padding: 0 var(--space-1);
    color: var(--warning);
    font-size: var(--text-xs);
  }
</style>
