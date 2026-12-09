<script lang="ts">
  // The main window layout from US-14. Entries come with US-04 to US-09; for now the
  // list shows its empty state.
  import Button from '../components/Button.svelte';
  import Logo from '../components/Logo.svelte';
  import type { VaultOverview } from '../lib/api';

  interface Props {
    overview: VaultOverview;
    onlock: () => void;
  }

  let { overview, onlock }: Props = $props();

  const countText = $derived(`${overview.entryCount} ${overview.entryCount === 1 ? 'entry' : 'entries'}`);
</script>

<div class="shell" data-testid="screen-main">
  <nav class="sidebar" aria-label="Vault">
    <div class="brand">
      <Logo size={22} />
      <span>FevLock</span>
    </div>

    <ul class="nav">
      <li>
        <button class="item active" aria-current="page" data-testid="sidebar-all">
          <span>All entries</span>
          <span class="count">{overview.entryCount}</span>
        </button>
      </li>
      <li>
        <button class="item" data-testid="sidebar-favorites"><span>Favorites</span></button>
      </li>
    </ul>

    <hr />

    <ul class="nav groups" aria-label="Groups">
      {#each overview.groups as group (group.id)}
        <li>
          <button class="item" data-testid="sidebar-group" data-group-id={group.id}>
            <span class="name">{group.name}</span>
            <span class="count">{group.entryCount}</span>
          </button>
        </li>
      {/each}
    </ul>

    <div class="bottom">
      <Button variant="ghost" testid="sidebar-new-entry" disabled title="Coming with US-05">+ New entry</Button>
      <Button variant="ghost" testid="sidebar-lock" onclick={onlock} title="Lock (Ctrl+L)">
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
          <rect x="5" y="11" width="14" height="9" rx="2" fill="none" stroke="currentColor" stroke-width="1.6" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="1.6" />
        </svg>
        Lock
      </Button>
    </div>
  </nav>

  <main class="content">
    <div class="empty" data-testid="list-empty">
      <p class="title">No entries yet</p>
      <p class="muted">Entries you add will show up here.</p>
      <Button variant="primary" testid="list-add-entry" disabled title="Coming with US-05">Add entry</Button>
    </div>
  </main>

  <footer class="statusbar">
    <span data-testid="statusbar-file">{overview.fileName}</span>
    <span aria-hidden="true">·</span>
    <span data-testid="statusbar-count">{countText}</span>
    <span class="spacer"></span>
    <span
      class="save"
      class:not-saved={overview.saveState === 'notSaved'}
      data-testid="statusbar-save-state"
      data-state={overview.saveState}
    >
      {overview.saveState === 'saved' ? '✓ Saved' : '⚠ Not saved'}
    </span>
  </footer>
</div>

<style>
  .shell {
    display: grid;
    grid-template-columns: var(--sidebar-width) 1fr;
    grid-template-rows: 1fr var(--statusbar-height);
    height: 100%;
  }

  .sidebar {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-4) var(--space-3) var(--space-3);
    background: var(--bg-panel);
    overflow: hidden;
  }

  .brand {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 0 var(--space-2) var(--space-3);
    font-size: var(--text-lg);
    font-weight: 650;
  }

  .nav {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .groups {
    flex: 1;
    overflow-y: auto;
  }

  .item {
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
    transition: background-color var(--dur-fast) var(--ease-out);
  }

  .item:hover {
    background: var(--bg-hover);
    color: var(--text);
  }

  .item.active {
    background: var(--bg-raised);
    color: var(--text);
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

  hr {
    width: 100%;
    margin: var(--space-2) 0;
    border: none;
    border-top: 1px solid var(--divider);
  }

  .bottom {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .bottom :global(.btn) {
    justify-content: flex-start;
    color: var(--text-muted);
  }

  .bottom :global(.btn:not(:disabled):hover) {
    color: var(--text);
  }

  .content {
    display: grid;
    place-items: center;
    background: var(--bg-app);
  }

  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    text-align: center;
  }

  .title {
    font-size: var(--text-lg);
    font-weight: 600;
  }

  .muted {
    margin-bottom: var(--space-3);
    color: var(--text-muted);
  }

  .statusbar {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 0 var(--space-4);
    background: var(--bg-panel);
    color: var(--text-muted);
    font-size: var(--text-xs);
  }

  .spacer {
    flex: 1;
  }

  .save.not-saved {
    color: var(--warning);
  }
</style>
