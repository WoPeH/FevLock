<script lang="ts">
  // The entry list (US-04). It is windowed: only the rows in view (plus a few above
  // and below) are in the DOM, so 1,000 entries scroll at 60 fps (AC 7).
  //
  // Rows animate only for explicit changes (US-15): a new row expands with a short
  // highlight (`addedId`), a deleted one collapses (`removingId`) and the rows below
  // slide up. Rows that enter or leave the window while scrolling do not animate.
  import { onMount } from 'svelte';
  import { flip } from 'svelte/animate';
  import { slide } from 'svelte/transition';
  import { cubicIn, cubicOut } from 'svelte/easing';
  import Icon from './Icon.svelte';
  import type { EntrySummary } from '../lib/api';
  import { avatarColour, avatarLetter } from '../lib/avatar';
  import { relativeTime } from '../lib/time';
  import { prefersReducedMotion } from '../lib/motion';

  const ROW_HEIGHT = 52;
  const OVERSCAN = 8;
  /** Used until the real height is known (and in tests, where layout is 0). */
  const FALLBACK_HEIGHT = 800;

  interface Props {
    entries: EntrySummary[];
    selectedId: string | null;
    addedId?: string | null;
    removingId?: string | null;
    onselect: (id: string) => void;
    onopen: (id: string) => void;
    oncopyusername: (id: string) => void;
    oncopypassword: (id: string) => void;
    oncontextmenu: (id: string, x: number, y: number) => void;
  }

  let {
    entries,
    selectedId,
    addedId = null,
    removingId = null,
    onselect,
    onopen,
    oncopyusername,
    oncopypassword,
    oncontextmenu,
  }: Props = $props();

  let viewport: HTMLDivElement;
  let scrollTop = $state(0);
  let height = $state(0);
  let now = $state(Date.now());

  const visibleHeight = $derived(height > 0 ? height : FALLBACK_HEIGHT);
  const start = $derived(Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN));
  const end = $derived(
    Math.min(entries.length, Math.ceil((scrollTop + visibleHeight) / ROW_HEIGHT) + OVERSCAN),
  );
  const rows = $derived(entries.slice(start, end));
  const selectedIndex = $derived(selectedId ? entries.findIndex((e) => e.id === selectedId) : -1);

  onMount(() => {
    height = viewport.clientHeight;
    const observer =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => (height = viewport.clientHeight))
        : null;
    observer?.observe(viewport);
    // Relative times ("5m ago") stay current.
    const timer = setInterval(() => (now = Date.now()), 60_000);
    return () => {
      observer?.disconnect();
      clearInterval(timer);
    };
  });

  /** Scrolls the least amount needed to show a row (keyboard selection, new entry). */
  export function reveal(id: string) {
    const index = entries.findIndex((e) => e.id === id);
    if (index < 0 || !viewport) return;
    const top = index * ROW_HEIGHT;
    const bottom = top + ROW_HEIGHT;
    const viewHeight = viewport.clientHeight || FALLBACK_HEIGHT;
    if (top < viewport.scrollTop) viewport.scrollTop = top;
    else if (bottom > viewport.scrollTop + viewHeight) viewport.scrollTop = bottom - viewHeight;
    scrollTop = viewport.scrollTop;
  }

  export function focus() {
    viewport?.focus();
  }

  function move(by: number) {
    if (entries.length === 0) return;
    const from = selectedIndex < 0 ? (by > 0 ? -1 : entries.length) : selectedIndex;
    const to = Math.min(entries.length - 1, Math.max(0, from + by));
    const id = entries[to].id;
    onselect(id);
    reveal(id);
  }

  function onkeydown(event: KeyboardEvent) {
    const mod = event.ctrlKey || event.metaKey;
    const page = Math.max(1, Math.floor(visibleHeight / ROW_HEIGHT) - 1);
    if (!mod && !event.altKey) {
      const steps: Record<string, number> = {
        ArrowDown: 1,
        ArrowUp: -1,
        PageDown: page,
        PageUp: -page,
        Home: -Infinity,
        End: Infinity,
      };
      const by = steps[event.key];
      if (by !== undefined) {
        event.preventDefault();
        move(Number.isFinite(by) ? by : by > 0 ? entries.length : -entries.length);
        return;
      }
      if (event.key === 'Enter' && selectedId) {
        event.preventDefault();
        onopen(selectedId);
      }
      return;
    }
    // Ctrl+B / Ctrl+C copy (US-09 AC 2, TD-03): only while the list has focus and no
    // text is selected; otherwise Ctrl+C is the normal text copy.
    if (mod && !event.altKey && !event.shiftKey && selectedId) {
      const key = event.key.toLowerCase();
      const textSelected = (window.getSelection()?.toString() ?? '') !== '';
      if (key === 'b') {
        event.preventDefault();
        oncopyusername(selectedId);
      } else if (key === 'c' && !textSelected) {
        event.preventDefault();
        oncopypassword(selectedId);
      }
    }
  }

  function rowIn(node: Element, id: string) {
    if (id !== addedId) return { duration: 0 };
    return prefersReducedMotion() ? { duration: 0 } : slide(node, { duration: 200, easing: cubicOut });
  }

  function rowOut(node: Element, id: string) {
    if (id !== removingId) return { duration: 0 };
    return prefersReducedMotion() ? { duration: 0 } : slide(node, { duration: 180, easing: cubicIn });
  }
</script>

<div
  class="viewport"
  bind:this={viewport}
  onscroll={() => (scrollTop = viewport.scrollTop)}
  role="listbox"
  aria-label="Entries"
  aria-activedescendant={selectedId ? `entry-${selectedId}` : undefined}
  tabindex="0"
  {onkeydown}
  data-testid="entry-list"
>
  <div style:height="{start * ROW_HEIGHT}px" aria-hidden="true"></div>
  {#each rows as entry (entry.id)}
    <div
      id="entry-{entry.id}"
      class="row"
      class:selected={entry.id === selectedId}
      class:added={entry.id === addedId}
      role="option"
      aria-selected={entry.id === selectedId}
      tabindex="-1"
      data-testid="entry-row"
      data-entry-id={entry.id}
      onclick={() => {
        onselect(entry.id);
        onopen(entry.id);
        viewport.focus();
      }}
      onkeydown={() => {}}
      oncontextmenu={(event) => {
        event.preventDefault();
        onselect(entry.id);
        oncontextmenu(entry.id, event.clientX, event.clientY);
      }}
      in:rowIn={entry.id}
      out:rowOut={entry.id}
      animate:flip={{ duration: 200, easing: cubicOut }}
    >
      <span class="avatar" style:background={avatarColour(entry.title)} aria-hidden="true">
        {avatarLetter(entry.title)}
      </span>
      <span class="names">
        <span class="title" data-testid="entry-title">{entry.title}</span>
        {#if entry.username}
          <span class="username" data-testid="entry-username">{entry.username}</span>
        {/if}
      </span>
      <span class="domain" data-testid="entry-domain">{entry.domain}</span>
      <span
        class="heart"
        class:on={entry.favorite}
        data-testid="entry-favorite"
        data-favorite={entry.favorite}
        title={entry.favorite ? 'Favorite' : undefined}
      >
        <Icon name="heart" size={14} filled={entry.favorite} />
        <span class="visually-hidden">{entry.favorite ? 'Favorite' : ''}</span>
      </span>
      <span class="modified" data-testid="entry-modified">{relativeTime(entry.modified, now)}</span>
    </div>
  {/each}
  <div style:height="{(entries.length - end) * ROW_HEIGHT}px" aria-hidden="true"></div>
</div>

<style>
  .viewport {
    height: 100%;
    overflow-y: auto;
    padding: 0 var(--space-3);
    contain: strict;
  }

  .viewport:focus-visible {
    outline-offset: -2px;
  }

  .row {
    display: grid;
    grid-template-columns: 32px minmax(0, 1.4fr) minmax(0, 1fr) 20px 84px;
    align-items: center;
    gap: var(--space-3);
    height: 52px;
    padding: 0 var(--space-3);
    border-radius: var(--radius);
    cursor: default;
    transition: background-color var(--dur-fast) var(--ease-out);
  }

  .row:hover {
    background: var(--bg-panel);
  }

  .row.selected {
    background: var(--bg-raised);
  }

  .row.added {
    animation: flash 900ms var(--ease-out);
  }

  @keyframes flash {
    from {
      background: var(--accent-soft);
    }
  }

  .avatar {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: var(--radius);
    color: var(--text);
    font-weight: 600;
  }

  .names {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .title,
  .username,
  .domain {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .title {
    font-weight: 550;
  }

  .username,
  .domain,
  .modified {
    color: var(--text-muted);
    font-size: var(--text-sm);
  }

  .modified {
    text-align: right;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .heart {
    display: grid;
    place-items: center;
    color: var(--text-muted);
    opacity: 0.35;
  }

  .heart.on {
    color: var(--text);
    opacity: 1;
  }

  @media (prefers-reduced-motion: reduce) {
    .row.added {
      animation: none;
    }
  }
</style>
