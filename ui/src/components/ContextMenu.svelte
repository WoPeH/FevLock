<script lang="ts" module>
  export interface MenuItem {
    label: string;
    testid: string;
    run: () => void;
    danger?: boolean;
    /** Shown but not usable; `hint` says why (US-12 AC 6). */
    disabled?: boolean;
    hint?: string;
  }
</script>

<script lang="ts">
  // The right-click menu on a row (US-08 AC 1) or a group (US-12 AC 4). Keyboard:
  // ↑/↓ move, Enter picks, Esc closes. A click anywhere else closes it. A disabled
  // item can still get focus, so its hint is read out, but does nothing.
  // On the phone it is a bottom sheet opened by a long-press (US-16 AC 6).
  import { onMount } from 'svelte';
  import { fade, fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { prefersReducedMotion } from '../lib/motion';

  interface Props {
    x: number;
    y: number;
    items: MenuItem[];
    onclose: () => void;
    /** A bottom sheet (phone) instead of a menu at the pointer. */
    sheet?: boolean;
    /** The sheet's heading: what the menu is for. */
    title?: string;
  }

  let { x, y, items, onclose, sheet = false, title }: Props = $props();

  function sheetIn(node: Element) {
    return prefersReducedMotion() ? fade(node, { duration: 120 }) : fly(node, { y: '100%', duration: 220, easing: cubicOut, opacity: 1 });
  }

  let menu: HTMLDivElement = $state()!;
  let left = $state(0);
  let top = $state(0);

  onMount(() => {
    if (!sheet) {
      // Keep the menu inside the window.
      // svelte-ignore state_referenced_locally
      left = Math.max(4, Math.min(x, window.innerWidth - menu.offsetWidth - 4));
      // svelte-ignore state_referenced_locally
      top = Math.max(4, Math.min(y, window.innerHeight - menu.offsetHeight - 4));
      (buttons().find((b) => b.getAttribute('aria-disabled') !== 'true') ?? buttons()[0])?.focus();
    } else {
      // No focus mark on a touch screen; focus the sheet itself for screen readers.
      menu.focus();
    }
    // The sheet's backdrop handles a tap outside itself (see below).
    const onPointerDown = (event: PointerEvent) => {
      if (!sheet && !menu.contains(event.target as Node)) onclose();
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('blur', onclose);
    // On a phone the window resizes for the keyboard and system bars; not a reason.
    if (!sheet) window.addEventListener('resize', onclose);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('blur', onclose);
      window.removeEventListener('resize', onclose);
    };
  });

  function buttons(): HTMLButtonElement[] {
    return [...menu.querySelectorAll<HTMLButtonElement>('button')];
  }

  function onkeydown(event: KeyboardEvent) {
    const all = buttons();
    const index = all.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      event.stopPropagation();
      onclose();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const by = event.key === 'ArrowDown' ? 1 : -1;
      all[(index + by + all.length) % all.length]?.focus();
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      all[event.key === 'Home' ? 0 : all.length - 1]?.focus();
    }
  }
</script>

{#snippet menuItems()}
  {#each items as item (item.testid)}
    <button
      type="button"
      role="menuitem"
      class:danger={item.danger}
      class:disabled={item.disabled}
      aria-disabled={item.disabled ? 'true' : undefined}
      aria-describedby={item.hint ? `${item.testid}-hint` : undefined}
      title={item.hint}
      data-testid={item.testid}
      onclick={() => {
        if (item.disabled) return;
        onclose();
        item.run();
      }}
    >
      {item.label}
      {#if item.hint}
        <span class="hint" id="{item.testid}-hint">{item.hint}</span>
      {/if}
    </button>
  {/each}
{/snippet}

{#if sheet}
  <!-- A tap outside closes the sheet and stops there: it must not also open what is
       under the finger. So the backdrop takes the whole tap and closes on its click. -->
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div
    class="backdrop"
    aria-hidden="true"
    data-testid="context-menu-backdrop"
    data-modal-backdrop
    onclick={(event) => {
      event.preventDefault();
      event.stopPropagation();
      onclose();
    }}
    transition:fade={{ duration: 150 }}
  ></div>
  <div
    class="sheet"
    role="menu"
    tabindex="-1"
    aria-label={title}
    bind:this={menu}
    {onkeydown}
    data-testid="context-menu"
    data-sheet="true"
    in:sheetIn
  >
    {#if title}
      <p class="sheet-title" data-testid="context-menu-title">{title}</p>
    {/if}
    {@render menuItems()}
  </div>
{:else}
  <div
    class="menu"
    role="menu"
    tabindex="-1"
    style:left="{left}px"
    style:top="{top}px"
    bind:this={menu}
    {onkeydown}
    data-testid="context-menu"
    in:fade={{ duration: 80 }}
  >
    {@render menuItems()}
  </div>
{/if}

<style>
  .menu {
    position: fixed;
    z-index: 15;
    display: flex;
    flex-direction: column;
    min-width: 180px;
    padding: var(--space-1);
    border-radius: var(--radius);
    background: var(--bg-hover);
    box-shadow: 0 10px 28px rgb(0 0 0 / 0.5);
  }

  button {
    display: flex;
    flex-direction: column;
    justify-content: center;
    min-height: 30px;
    padding: var(--space-1) var(--space-3);
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    text-align: left;
    cursor: pointer;
  }

  button:hover,
  button:focus-visible {
    background: var(--bg-raised);
    outline: none;
  }

  .danger {
    color: var(--warning);
  }

  .disabled {
    color: var(--text-muted);
    cursor: default;
  }

  .disabled:hover {
    background: transparent;
  }

  .hint {
    color: var(--text-muted);
    font-size: var(--text-xs);
  }

  /* ----- Phone: bottom sheet (US-16 AC 6) ----- */

  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 14;
    background: rgb(0 0 0 / 0.5);
  }

  .sheet {
    position: fixed;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: 15;
    display: flex;
    flex-direction: column;
    padding: var(--space-2) var(--space-2) var(--space-4);
    border-radius: 16px 16px 0 0;
    background: var(--bg-panel);
    box-shadow: 0 -10px 28px rgb(0 0 0 / 0.5);
  }

  .sheet:focus {
    outline: none;
  }

  .sheet-title {
    overflow: hidden;
    padding: var(--space-3) var(--space-3) var(--space-2);
    color: var(--text-muted);
    font-size: var(--text-sm);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .sheet button {
    min-height: 52px;
    padding: var(--space-2) var(--space-3);
    font-size: var(--text-base);
  }

  .sheet button:hover {
    background: transparent;
  }

  .sheet button:active {
    background: var(--bg-raised);
  }
</style>
