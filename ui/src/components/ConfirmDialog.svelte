<script lang="ts" generics="T extends string">
  // A small modal question. Esc picks the action marked `cancel`.
  import { onMount } from 'svelte';
  import { fade, scale } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import Button from './Button.svelte';
  import { prefersReducedMotion } from '../lib/motion';
  import type { DialogAction } from '../lib/dialog';

  interface Props {
    title: string;
    message: string;
    actions: DialogAction<T>[];
    testid: string;
    busy?: boolean;
    error?: string | null;
    onchoose: (value: T) => void;
  }

  let { title, message, actions, testid, busy = false, error = null, onchoose }: Props = $props();

  let dialog: HTMLDivElement;
  const titleId = $derived(`${testid}-title`);
  const messageId = $derived(`${testid}-message`);

  onMount(() => {
    dialog.querySelector<HTMLButtonElement>('button')?.focus();
  });

  /** Tab and Shift+Tab stay inside the dialog: what is behind it can't be used now. */
  function keepFocusInside(event: KeyboardEvent) {
    const focusable = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input, select, textarea')];
    if (focusable.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === dialog)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === 'Tab') {
      keepFocusInside(event);
    } else if (event.key === 'Escape') {
      const cancel = actions.find((a) => a.cancel);
      if (cancel && !busy) {
        event.stopPropagation();
        onchoose(cancel.value);
      }
    }
  }

  function pop(node: Element) {
    return prefersReducedMotion()
      ? fade(node, { duration: 120 })
      : scale(node, { start: 0.96, duration: 160, easing: cubicOut });
  }
</script>

<div class="backdrop" data-modal-backdrop transition:fade={{ duration: 120 }}>
  <div
    class="dialog"
    role="alertdialog"
    aria-modal="true"
    aria-labelledby={titleId}
    aria-describedby={messageId}
    data-testid={testid}
    tabindex="-1"
    bind:this={dialog}
    {onkeydown}
    in:pop
  >
    <h2 id={titleId}>{title}</h2>
    <p id={messageId}>{message}</p>
    {#if error}
      <p class="error" role="alert" data-testid="{testid}-error">{error}</p>
    {/if}
    <div class="actions">
      {#each actions as action (action.value)}
        <Button
          variant={action.variant ?? 'secondary'}
          testid={action.testid}
          disabled={busy}
          onclick={() => onchoose(action.value)}
        >
          {action.label}
        </Button>
      {/each}
    </div>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    display: grid;
    place-items: center;
    padding: var(--space-5);
    background: rgb(0 0 0 / 0.55);
    z-index: 10;
  }

  .dialog {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    width: min(420px, 100%);
    padding: var(--space-5);
    border-radius: var(--radius-lg);
    background: var(--bg-raised);
    box-shadow: 0 16px 48px rgb(0 0 0 / 0.5);
  }

  h2 {
    font-size: var(--text-lg);
    font-weight: 600;
  }

  p {
    color: var(--text-muted);
  }

  .error {
    color: var(--warning);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-2);
    margin-top: var(--space-2);
  }
</style>
