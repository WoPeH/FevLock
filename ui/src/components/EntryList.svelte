<script lang="ts">
  // The entry list (US-04). It is windowed: only the rows in view (plus a few above
  // and below) are in the DOM, so 1,000 entries scroll at 60 fps (AC 7).
  //
  // Rows move only for real changes to the list (US-15): after an add, a delete, an
  // undo, a rename or a removed favorite, rows slide from their old place to the new
  // one. A new row gets a short highlight (`addedId`); a row that goes fades away
  // while the rows below close the gap (a copy of it, as the real row is gone).
  //
  // There are deliberately no Svelte transitions or `animate:` on the rows. Those also
  // fire when rows enter or leave the window while scrolling, and made rows lag
  // behind the scroll. Instead, `previous` and the row height give each row's old
  // and new position, and only a change of at most one entry is animated.
  //
  // A new search (`filterKey` changes, US-11) is the other case: the rows on screen
  // that stay slide to their new place, new ones fade in, and the ones that drop out
  // fade away where they were (copies of them, as the real rows are gone by then).
  import { onMount, untrack } from 'svelte';
  import Icon from './Icon.svelte';
  import type { EntrySummary, Range16 } from '../lib/api';
  import { avatarColour, avatarLetter } from '../lib/avatar';
  import { highlightParts } from '../lib/highlight';
  import { entryDrag } from '../lib/entryDrag.svelte';
  import { relativeTime } from '../lib/time';
  import { popHeart, prefersReducedMotion } from '../lib/motion';
  import { longPress } from '../lib/longPress';

  const ROW_HEIGHT = 52;
  const OVERSCAN = 8;
  /** Used until the real height is known (and in tests, where layout is 0). */
  const FALLBACK_HEIGHT = 800;
  const EASE_OUT = 'cubic-bezier(0.215, 0.61, 0.355, 1)';
  /** Rows sliding to a new place, and rows collapsing out of the way of those. */
  const SLIDE = { duration: 200, easing: EASE_OUT };

  /** A row, with match positions while a search is shown (US-11 AC 4). */
  type ListEntry = EntrySummary & { titleRanges?: Range16[]; usernameRanges?: Range16[] };

  interface Props {
    entries: ListEntry[];
    selectedId: string | null;
    addedId?: string | null;
    /** The query of the results shown, or `null` for a normal view. */
    filterKey?: string | null;
    onselect: (id: string) => void;
    onopen: (id: string) => void;
    oncopyusername: (id: string) => void;
    oncopypassword: (id: string) => void;
    oncontextmenu: (id: string, x: number, y: number) => void;
    /** The heart (US-13): the wanted state. */
    onfavorite: (id: string, favorite: boolean) => void;
    /** A row dropped on a group in the sidebar (US-12 AC 9). Without it rows don't drag. */
    onmove?: (id: string, groupId: string) => void;
    /**
     * Touch (US-16 AC 5, 6): swiping a row left or right past the line runs this, and a
     * long-press opens `oncontextmenu`. Without it rows don't swipe.
     */
    onswipe?: (id: string, direction: 'left' | 'right') => void;
  }

  let {
    entries,
    selectedId,
    addedId = null,
    filterKey = null,
    onselect,
    onopen,
    oncopyusername,
    oncopypassword,
    oncontextmenu,
    onfavorite,
    onmove,
    onswipe,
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

  // ----- Selection highlight (US-15 "List row": it glides to the new row) ------------
  // One element behind the rows, in the list's content, so it scrolls with them and
  // never flickers when rows enter or leave the window. It glides for a nearby move
  // (click, arrow keys, the rows sliding after a change) and simply appears for a jump:
  // Home/End, more than a screen away, another view or a new search.

  let glide = $state(false);
  let glideFrom = { index: -1, entries: [] as ListEntry[], key: null as string | null };

  $effect.pre(() => {
    const index = selectedIndex;
    const list = entries;
    const key = filterKey;
    untrack(() => {
      const sameList = list === glideFrom.entries || (key === glideFrom.key && isSmallChange(glideFrom.entries, list));
      glide =
        sameList &&
        glideFrom.index >= 0 &&
        index >= 0 &&
        Math.abs(index - glideFrom.index) * ROW_HEIGHT <= visibleHeight &&
        !prefersReducedMotion();
      glideFrom = { index, entries: list, key };
    });
  });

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

  /** ↓ in the search field (US-11 AC 9): select the first row and focus the list. */
  export function focusFirst() {
    if (entries.length === 0) return;
    const id = entries[0].id;
    onselect(id);
    reveal(id);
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

  // ----- Moves after a change (not after scrolling: `entries` stays the same then) ---

  /** The list before the last change, to know where each row was. */
  let previous: ListEntry[] = [];
  /** Old index per id, when the last change should animate. */
  let moves: Map<string, number> | null = null;
  /** Copies of the rows on screen that the last small change removed. */
  let leaving: Ghost[] = [];
  /** `undefined` until the first render, so the first list does not animate. */
  let previousKey: string | null | undefined = undefined;

  interface Ghost {
    node: HTMLElement;
    /** Position on screen, relative to the top of the viewport. */
    y: number;
    left: number;
    width: number;
  }
  /** What was on screen before a new search, and where the list scrolls to. */
  let filtering: { y: Map<string, number>; ghosts: Ghost[]; scrollTo: number } | null = null;

  function onScreen(y: number): boolean {
    return y > -ROW_HEIGHT && y < visibleHeight;
  }

  /** Taken before the DOM changes: the rows that are about to go are still there. */
  function snapshot(before: ListEntry[], after: ListEntry[]) {
    const oldTop = viewport.scrollTop;
    const index = new Map(before.map((e, i) => [e.id, i]));
    const staying = new Set(after.map((e) => e.id));
    const y = new Map<string, number>();
    const ghosts: Ghost[] = [];
    for (const row of viewport.querySelectorAll<HTMLElement>('[data-entry-id]')) {
      const id = row.dataset.entryId as string;
      const i = index.get(id);
      if (i === undefined) continue;
      const top = i * ROW_HEIGHT - oldTop;
      if (!onScreen(top)) continue;
      y.set(id, top);
      if (!staying.has(id)) ghosts.push({ node: ghostOf(row), y: top, left: row.offsetLeft, width: row.offsetWidth });
    }
    return { y, ghosts };
  }

  /** A copy that only looks like the row: no id, not focusable, hidden from tests and readers. */
  function ghostOf(row: HTMLElement): HTMLElement {
    const node = row.cloneNode(true) as HTMLElement;
    for (const name of ['id', 'role', 'aria-selected', 'tabindex', 'data-testid', 'data-entry-id']) {
      node.removeAttribute(name);
    }
    node.setAttribute('aria-hidden', 'true');
    node.classList.add('ghost');
    return node;
  }

  // ----- Swipe (US-16 AC 5) ------------------------------------------------------------
  // Left deletes (with Undo), right copies the password. The row follows the finger
  // over a strip that names the action; past a third of the width, or with a quick
  // flick, letting go runs it. A mostly vertical move is a scroll and is left alone
  // (rows have `touch-action: pan-y`).

  const SWIPE_SHARE = 0.35;
  /** px/ms */
  const FLICK_SPEED = 0.6;
  /** Movement before the direction is decided: the same as the long-press slop. */
  const SWIPE_DECIDE = 10;
  const SETTLE_MS = 180;

  let swipe = $state<{ id: string; dx: number; width: number; dir: 'left' | 'right'; settling: boolean } | null>(
    null,
  );
  let track: {
    id: string;
    pointerId: number;
    x0: number;
    y0: number;
    axis: 'x' | 'y' | null;
    lastX: number;
    lastT: number;
    speed: number;
  } | null = null;
  /** The click after a swipe must not open the entry. */
  let swallowClickUntil = 0;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;

  const swipeIndex = $derived(swipe ? entries.findIndex((e) => e.id === swipe?.id) : -1);
  const swipeArmed = $derived(swipe !== null && Math.abs(swipe.dx) >= swipe.width * SWIPE_SHARE);

  // A row swiped away is done once the list no longer has it.
  $effect(() => {
    if (swipe && swipeIndex < 0) swipe = null;
  });

  function swipeDown(event: PointerEvent, id: string) {
    if (!onswipe || event.pointerType !== 'touch' || !event.isPrimary || swipe?.settling) return;
    track = {
      id,
      pointerId: event.pointerId,
      x0: event.clientX,
      y0: event.clientY,
      axis: null,
      lastX: event.clientX,
      lastT: event.timeStamp,
      speed: 0,
    };
  }

  function swipeMove(event: PointerEvent) {
    if (!track || event.pointerId !== track.pointerId) return;
    const dx = event.clientX - track.x0;
    const dy = event.clientY - track.y0;
    if (track.axis === null) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_DECIDE) return;
      track.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (track.axis === 'y') {
        track = null;
        return;
      }
      (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    }
    const dt = event.timeStamp - track.lastT;
    if (dt > 0) track.speed = (event.clientX - track.lastX) / dt;
    track.lastX = event.clientX;
    track.lastT = event.timeStamp;
    const width = (event.currentTarget as HTMLElement).offsetWidth || 360;
    // Right (copy) stops at 60 % of the width: the row comes back anyway.
    const clamped = Math.max(-width, Math.min(width * 0.6, dx));
    swipe = { id: track.id, dx: clamped, width, dir: clamped < 0 ? 'left' : 'right', settling: false };
  }

  function swipeEnd(event: PointerEvent) {
    if (!track || event.pointerId !== track.pointerId) return;
    const gesture = track;
    track = null;
    if (gesture.axis !== 'x' || !swipe) return;
    swallowClickUntil = performance.now() + 400;
    const { id, dx, width, dir } = swipe;
    const far = Math.abs(dx) >= width * SWIPE_SHARE;
    const flick =
      Math.abs(gesture.speed) >= FLICK_SPEED && Math.sign(gesture.speed) === Math.sign(dx) && Math.abs(dx) > 40;
    const run = event.type !== 'pointercancel' && (far || flick);
    clearTimeout(settleTimer);
    if (run && dx < 0) {
      // Out it goes; the list then closes the gap as for any delete.
      swipe = { id, dx: -width, width, dir, settling: true };
      const done = () => onswipe?.(id, 'left');
      if (prefersReducedMotion()) done();
      else setTimeout(done, SETTLE_MS);
      // If the delete fails, the row comes back.
      settleTimer = setTimeout(() => settleBack(id), 2000);
    } else {
      if (run) onswipe?.(id, 'right');
      settleBack(id);
    }
  }

  function settleBack(id: string) {
    if (swipe?.id !== id) return;
    swipe = { ...swipe, dx: 0, settling: true };
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      if (swipe?.id === id && swipe.dx === 0) swipe = null;
    }, SETTLE_MS + 20);
  }

  /** A new search starts at the top; back in the view, the selected row is in sight. */
  function scrollTargetFor(next: ListEntry[], key: string | null): number {
    if (key !== null) return 0;
    const index = selectedId ? next.findIndex((e) => e.id === selectedId) : -1;
    if (index < 0) return 0;
    const max = Math.max(0, next.length * ROW_HEIGHT - visibleHeight);
    return Math.min(max, Math.max(0, index * ROW_HEIGHT - (visibleHeight - ROW_HEIGHT) / 2));
  }

  function fadeOut(ghosts: Ghost[], scrollTo: number) {
    for (const ghost of ghosts) {
      Object.assign(ghost.node.style, {
        position: 'absolute',
        top: `${scrollTo + ghost.y}px`,
        left: `${ghost.left}px`,
        width: `${ghost.width}px`,
        pointerEvents: 'none',
      });
      viewport.append(ghost.node);
      // The copy collapses from the bottom exactly as fast as the row below slides up
      // into its place (same duration and easing), so the two never overlap. A plain
      // fade left both rows visible in one spot for a moment.
      const animation = ghost.node.animate(
        [
          { opacity: 1, clipPath: 'inset(0 0 0 0)' },
          { opacity: 0, clipPath: 'inset(0 0 100% 0)' },
        ],
        { ...SLIDE, fill: 'forwards' },
      );
      animation.onfinish = animation.oncancel = () => ghost.node.remove();
    }
  }

  function animateFilter(from: NonNullable<typeof filtering>, next: ListEntry[]) {
    const to = new Map(next.map((e, i) => [e.id, i]));
    for (const row of viewport.querySelectorAll<HTMLElement>('[data-entry-id]')) {
      const id = row.dataset.entryId as string;
      const y = (to.get(id) ?? 0) * ROW_HEIGHT - from.scrollTo;
      if (!onScreen(y)) continue;
      const before = from.y.get(id);
      if (before === undefined) {
        row.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: EASE_OUT });
      } else if (before !== y) {
        row.animate([{ transform: `translateY(${before - y}px)` }, { transform: 'none' }], SLIDE);
      }
    }
    fadeOut(from.ghosts, from.scrollTo);
  }

  /** Add, delete, undo or rename: at most one id came or went. Not a view switch. */
  function isSmallChange(before: EntrySummary[], after: EntrySummary[]): boolean {
    if (before.length === 0 || Math.abs(before.length - after.length) > 1) return false;
    const ids = new Set(before.map((e) => e.id));
    let differences = Math.abs(before.length - after.length);
    for (const e of after) if (!ids.has(e.id)) differences += 1;
    return differences <= 2;
  }

  $effect.pre(() => {
    const next = entries;
    const key = filterKey;
    untrack(() => {
      moves = null;
      leaving = [];
      filtering = null;
      const keyChanged = previousKey !== undefined && key !== previousKey;
      previousKey = key;
      if (keyChanged && viewport) {
        const scrollTo = scrollTargetFor(next, key);
        filtering = prefersReducedMotion()
          ? { y: new Map(), ghosts: [], scrollTo }
          : { ...snapshot(previous, next), scrollTo };
        // The rows for the new position are rendered now; the viewport itself scrolls
        // once the spacers have the new height (below).
        scrollTop = scrollTo;
      } else if (isSmallChange(previous, next)) {
        moves = new Map(previous.map((e, i) => [e.id, i]));
        if (viewport && !prefersReducedMotion()) leaving = snapshot(previous, next).ghosts;
      }
      previous = next;
    });
  });

  $effect(() => {
    const next = entries;
    void filterKey;
    untrack(() => {
      const from = moves;
      const filter = filtering;
      const ghosts = leaving;
      moves = null;
      leaving = [];
      filtering = null;
      if (!viewport) return;
      if (filter) {
        if (viewport.scrollTop !== filter.scrollTo) viewport.scrollTop = filter.scrollTo;
        if (!prefersReducedMotion()) animateFilter(filter, next);
        return;
      }
      if (!from || prefersReducedMotion()) return;
      fadeOut(ghosts, viewport.scrollTop);
      const to = new Map(next.map((e, i) => [e.id, i]));
      for (const row of viewport.querySelectorAll<HTMLElement>('[data-entry-id]')) {
        const id = row.dataset.entryId as string;
        const before = from.get(id);
        const after = to.get(id);
        if (before === undefined || after === undefined || before === after) continue;
        const dy = (before - after) * ROW_HEIGHT;
        // A row that comes from far away just appears in its new place.
        if (Math.abs(dy) > visibleHeight) continue;
        row.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], SLIDE);
      }
    });
  });
</script>

{#snippet marked(text: string, ranges: Range16[] | undefined)}{#each highlightParts(text, ranges) as part, i (i)}{#if part.match}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}{/snippet}

<div
  class="viewport"
  class:swipeable={onswipe !== undefined}
  bind:this={viewport}
  onscroll={() => (scrollTop = viewport.scrollTop)}
  role="listbox"
  aria-label="Entries"
  aria-activedescendant={selectedId ? `entry-${selectedId}` : undefined}
  tabindex="0"
  {onkeydown}
  data-testid="entry-list"
>
  {#if selectedIndex >= 0}
    <div
      class="selection"
      class:glide
      aria-hidden="true"
      data-testid="selection-highlight"
      data-glide={glide}
      style:transform="translateY({selectedIndex * ROW_HEIGHT}px)"
    ></div>
  {/if}
  {#if swipe && swipeIndex >= 0}
    <div
      class="swipe-action {swipe.dir}"
      class:armed={swipeArmed}
      aria-hidden="true"
      data-testid="swipe-action"
      data-action={swipe.dir === 'left' ? 'delete' : 'copy'}
      data-armed={swipeArmed}
      style:transform="translateY({swipeIndex * ROW_HEIGHT}px)"
    >
      {#if swipe.dir === 'right'}
        <span class="swipe-label"><Icon name="key" size={18} /> Copy password</span>
      {:else}
        <span class="swipe-label">Delete <Icon name="trash" size={18} /></span>
      {/if}
    </div>
  {/if}
  <div style:height="{start * ROW_HEIGHT}px" aria-hidden="true"></div>
  {#each rows as entry (entry.id)}
    <div
      id="entry-{entry.id}"
      class="row"
      class:selected={entry.id === selectedId}
      class:added={entry.id === addedId}
      class:dragged={entry.id === entryDrag.entry?.id}
      class:swiping={swipe?.id === entry.id}
      class:settling={swipe?.id === entry.id && swipe.settling}
      style:transform={swipe?.id === entry.id ? `translateX(${swipe.dx}px)` : undefined}
      role="option"
      aria-selected={entry.id === selectedId}
      tabindex="-1"
      data-testid="entry-row"
      data-entry-id={entry.id}
      onclick={() => {
        if (performance.now() < swallowClickUntil) return;
        onselect(entry.id);
        onopen(entry.id);
        viewport.focus();
      }}
      onkeydown={() => {}}
      onpointerdown={(event) => swipeDown(event, entry.id)}
      onpointermove={swipeMove}
      onpointerup={swipeEnd}
      onpointercancel={swipeEnd}
      use:longPress={{
        enabled: onswipe !== undefined,
        onlongpress: (x, y) => {
          onselect(entry.id);
          oncontextmenu(entry.id, x, y);
        },
      }}
      onmousedown={(event) => {
        if (!onmove || (event.target as Element).closest('.heart')) return;
        entryDrag.press(event, { id: entry.id, title: entry.title, groupId: entry.groupId }, onmove);
      }}
      oncontextmenu={(event) => {
        event.preventDefault();
        onselect(entry.id);
        oncontextmenu(entry.id, event.clientX, event.clientY);
      }}
    >
      <span
        class="avatar"
        style:background={avatarColour(entry.title)}
        aria-hidden="true"
        data-testid="entry-avatar"
      >
        {avatarLetter(entry.title)}
      </span>
      <span class="names">
        <span class="title" data-testid="entry-title">{@render marked(entry.title, entry.titleRanges)}</span>
        {#if entry.username}
          <span class="username" data-testid="entry-username"
            >{@render marked(entry.username, entry.usernameRanges)}</span
          >
        {/if}
      </span>
      <span class="domain" data-testid="entry-domain">{entry.domain}</span>
      <button
        type="button"
        class="heart"
        class:on={entry.favorite}
        tabindex="-1"
        aria-pressed={entry.favorite}
        aria-label={entry.favorite ? 'Remove from favorites' : 'Add to favorites'}
        title={entry.favorite ? 'Remove from favorites' : 'Add to favorites'}
        data-testid="entry-favorite"
        data-favorite={entry.favorite}
        onpointerdown={(event) => {
          // A mouse click keeps focus in the list, for its keys. A finger tap must move
          // focus like any other button: a search field that kept it would bring the
          // keyboard back after back had closed it (D-01).
          if (event.pointerType !== 'touch') event.preventDefault();
        }}
        onclick={(event) => {
          // Only the heart: the row is not selected or opened.
          event.stopPropagation();
          if (!entry.favorite) popHeart(event.currentTarget);
          onfavorite(entry.id, !entry.favorite);
        }}
      >
        <Icon name="heart" size={14} filled={entry.favorite} />
      </button>
      <span class="modified" data-testid="entry-modified">{relativeTime(entry.modified, now)}</span>
    </div>
  {/each}
  <div style:height="{(entries.length - end) * ROW_HEIGHT}px" aria-hidden="true"></div>
</div>

<style>
  .viewport {
    /* Holds the fading copies of rows that drop out of a search. */
    position: relative;
    height: 100%;
    overflow-y: auto;
    padding: 0 var(--space-3);
    contain: strict;
    /* The spacers change height while scrolling; the browser must not "help" by
       moving the scroll position to keep a row in place. */
    overflow-anchor: none;
  }

  /* Keyboard focus (US-14 AC 5) is shown on the selected row, not as a box around the
     whole list. With nothing selected, a quiet ring marks the list itself. */
  .viewport:focus-visible {
    outline: none;
  }

  .viewport:focus-visible .selection {
    box-shadow: inset 0 0 0 1px var(--accent);
  }

  .viewport:focus-visible:not(:has(.selection)) {
    border-radius: var(--radius);
    box-shadow: inset 0 0 0 1px var(--accent);
  }

  /* Behind the rows (they come later and are positioned too). */
  /* Behind a row being swiped (US-16 AC 5): what letting go will do. */
  .swipe-action {
    position: absolute;
    top: 0;
    right: var(--space-3);
    left: var(--space-3);
    display: flex;
    align-items: center;
    height: 52px;
    padding: 0 var(--space-4);
    border-radius: var(--radius);
    background: var(--bg-panel);
    color: var(--text-muted);
    font-weight: 550;
    pointer-events: none;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }

  .swipe-action.left {
    justify-content: flex-end;
  }

  .swipe-action.left.armed {
    background: rgb(240 180 41 / 0.16);
    color: var(--warning);
  }

  .swipe-action.right.armed {
    background: var(--bg-hover);
    color: var(--text);
  }

  .swipe-label {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .swipeable .row {
    touch-action: pan-y;
    -webkit-touch-callout: none;
  }

  /* A swiped row covers the action strip. */
  .row.swiping,
  .row.swiping:hover {
    background: var(--bg-app);
  }

  .row.swiping.selected {
    background: var(--bg-raised);
  }

  .row.settling {
    transition:
      transform 180ms var(--ease-out),
      background-color var(--dur-fast) var(--ease-out);
  }

  .selection {
    position: absolute;
    top: 0;
    right: var(--space-3);
    left: var(--space-3);
    height: 52px;
    border-radius: var(--radius);
    background: var(--bg-raised);
    pointer-events: none;
  }

  .selection.glide {
    transition: transform 150ms var(--ease-out);
  }

  @media (prefers-reduced-motion: reduce) {
    .selection.glide {
      transition: none;
    }
  }

  .row {
    position: relative;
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

  /* The selected row's background is the gliding highlight; hover adds nothing. */
  .row.selected,
  .row.selected:hover {
    background: transparent;
  }

  .row.added {
    animation: flash 900ms var(--ease-out);
  }

  /* The row being dragged onto a group (US-12 AC 9). */
  .row.dragged {
    opacity: 0.45;
  }

  @keyframes flash {
    from {
      background: var(--accent-soft);
      opacity: 0;
    }
    20% {
      opacity: 1;
    }
  }

  mark {
    border-radius: 3px;
    background: var(--mark);
    color: var(--text);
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
    position: relative;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    margin: 0 -2px;
    padding: 0;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-muted);
    opacity: 0.35;
    cursor: pointer;
    transition:
      opacity var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out),
      background-color var(--dur-fast) var(--ease-out);
  }

  .row:hover .heart {
    opacity: 0.7;
  }

  .heart:hover {
    background: var(--bg-hover);
    color: var(--text);
    opacity: 1;
  }

  .heart.on,
  .row:hover .heart.on {
    color: var(--text);
    opacity: 1;
  }

  /* Phones (US-16 AC 7, from 360 dp): no website column, a larger avatar. */
  @media (max-width: 600px) {
    .row {
      grid-template-columns: 40px minmax(0, 1fr) 24px auto;
    }

    .avatar {
      width: 40px;
      height: 40px;
    }

    .domain {
      display: none;
    }
  }

  /* US-13 AC 6: a 48 × 48 touch target without changing the row's layout. Always in the
     Android app (D-02). */
  @media (pointer: coarse) {
    .heart::after {
      content: '';
      position: absolute;
      inset: -12px;
    }
  }

  :global(html.android) .heart::after {
    content: '';
    position: absolute;
    inset: -12px;
  }

  @media (prefers-reduced-motion: reduce) {
    .row.added {
      animation: none;
    }
  }
</style>
