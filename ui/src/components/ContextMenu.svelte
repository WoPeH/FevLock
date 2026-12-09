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
  import { onMount } from 'svelte';
  import { fade } from 'svelte/transition';

  interface Props {
    x: number;
    y: number;
    items: MenuItem[];
    onclose: () => void;
  }

  let { x, y, items, onclose }: Props = $props();

  let menu: HTMLDivElement;
  let left = $state(0);
  let top = $state(0);

  onMount(() => {
    // Keep the menu inside the window.
    // svelte-ignore state_referenced_locally
    left = Math.max(4, Math.min(x, window.innerWidth - menu.offsetWidth - 4));
    // svelte-ignore state_referenced_locally
    top = Math.max(4, Math.min(y, window.innerHeight - menu.offsetHeight - 4));
    (buttons().find((b) => b.getAttribute('aria-disabled') !== 'true') ?? buttons()[0])?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!menu.contains(event.target as Node)) onclose();
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('blur', onclose);
    window.addEventListener('resize', onclose);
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
</div>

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
</style>
