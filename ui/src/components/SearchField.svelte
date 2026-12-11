<script lang="ts">
  // The search field above the entry list (US-11). It only reports what is typed;
  // MainShell runs the search. Nothing here is stored (AC 8).
  import Icon from './Icon.svelte';

  interface Props {
    value: string;
    oninput: (value: string) => void;
    /** Esc in the field or ×: clear the search and show the previous view (AC 6). */
    onclear: () => void;
    /** ↓ in the field: go to the first result (AC 9). */
    ondown: () => void;
  }

  let { value, oninput, onclear, ondown }: Props = $props();

  let input: HTMLInputElement;

  /** Ctrl+F (AC 1): focus the field and select what is in it. */
  export function focus() {
    input?.focus();
    input?.select();
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (event.key === 'Escape' && value !== '') {
      // Only clears the search; the window's Esc (close the panel) must not run too.
      event.preventDefault();
      event.stopPropagation();
      onclear();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      ondown();
    }
  }
</script>

<div class="search" role="search">
  <span class="icon"><Icon name="search" size={15} /></span>
  <input
    bind:this={input}
    type="text"
    placeholder="Search"
    aria-label="Search entries"
    title="Search (Ctrl+F)"
    autocomplete="off"
    spellcheck="false"
    data-testid="search-input"
    {value}
    oninput={(event) => oninput(event.currentTarget.value)}
    {onkeydown}
  />
  {#if value !== ''}
    <button
      type="button"
      class="clear"
      aria-label="Clear search"
      title="Clear search (Esc)"
      data-testid="search-clear"
      onclick={() => {
        onclear();
        input.focus();
      }}
    >
      <Icon name="close" size={14} />
    </button>
  {/if}
</div>

<style>
  .search {
    position: relative;
    display: flex;
    align-items: center;
    width: 260px;
    max-width: 100%;
  }

  .icon {
    position: absolute;
    left: var(--space-3);
    display: grid;
    color: var(--text-muted);
    pointer-events: none;
  }

  input {
    width: 100%;
    height: var(--search-height);
    padding: 0 32px 0 34px;
    border: none;
    border-radius: var(--radius);
    background: var(--bg-raised);
    box-shadow: inset 0 0 0 1px transparent;
    transition: box-shadow var(--dur-fast) var(--ease-out);
  }

  input::placeholder {
    color: var(--text-muted);
  }

  input:focus-visible {
    outline: none;
    box-shadow: inset 0 0 0 1px var(--accent);
  }

  .clear {
    position: absolute;
    right: 4px;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }

  .clear:hover {
    background: var(--bg-hover);
    color: var(--text);
  }
</style>
