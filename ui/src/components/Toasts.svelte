<script lang="ts">
  // Toasts slide up from the bottom; a bar shows the time left (US-15). The bar uses
  // only `transform: scaleX`, so it costs nothing on the main thread.
  import { fly, fade } from 'svelte/transition';
  import { cubicIn, cubicOut } from 'svelte/easing';
  import { flip } from 'svelte/animate';
  import { toasts } from '../lib/toasts.svelte';
  import { prefersReducedMotion } from '../lib/motion';

  /** Distance from the bottom; the phone layout keeps toasts above its bottom bar. */
  let { bottom }: { bottom?: string } = $props();

  function enter(node: Element) {
    return prefersReducedMotion()
      ? fade(node, { duration: 120 })
      : fly(node, { y: 16, duration: 200, easing: cubicOut });
  }

  function leave(node: Element) {
    return prefersReducedMotion()
      ? fade(node, { duration: 100 })
      : fly(node, { y: 12, duration: 140, easing: cubicIn });
  }
</script>

<div class="toasts" aria-live="polite" style:bottom>
  {#each toasts.items as toast (toast.id)}
    <div
      class="toast"
      class:error={toast.kind === 'error'}
      role={toast.kind === 'error' ? 'alert' : 'status'}
      data-testid="toast"
      data-kind={toast.kind}
      in:enter
      out:leave
      animate:flip={{ duration: 160 }}
    >
      <span class="message" data-testid="toast-message">{toast.message}</span>
      {#if toast.action}
        {@const action = toast.action}
        <button
          type="button"
          class="action"
          data-testid={action.testid}
          onclick={() => {
            toasts.dismiss(toast.id);
            action.run();
          }}
        >
          {action.label}
        </button>
      {/if}
      <button
        type="button"
        class="close"
        aria-label="Dismiss"
        data-testid="toast-dismiss"
        onclick={() => toasts.dismiss(toast.id)}
      >
        ×
      </button>
      <span class="bar" style:animation-duration="{toast.duration}ms" aria-hidden="true" data-testid="toast-bar"></span>
    </div>
  {/each}
</div>

<style>
  /* A dialog or bottom sheet is modal: toasts step back until it closes, so they never cover
     it (D-03). Toasts last up to 30 s, and the form's sheets and dialogs sit inside the
     details-and-form screen's own stacking order, so z-index can't put toasts under them. */
  :global(body:has([data-modal-backdrop])) .toasts {
    visibility: hidden;
  }

  .toasts {
    position: fixed;
    left: 50%;
    bottom: calc(var(--statusbar-height) + var(--space-4));
    z-index: 20;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    transform: translateX(-50%);
    pointer-events: none;
  }

  .toast {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 260px;
    max-width: 440px;
    padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
    overflow: hidden;
    border-radius: var(--radius);
    background: var(--bg-hover);
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.45);
    pointer-events: auto;
  }

  .toast.error .message {
    color: var(--warning);
  }

  .message {
    flex: 1;
  }

  .action,
  .close {
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    cursor: pointer;
    transition: background-color var(--dur-fast) var(--ease-out);
  }

  .action {
    min-height: var(--touch-target);
    padding: var(--space-1) var(--space-3);
    color: var(--accent);
    font-weight: 600;
  }

  .close {
    width: max(28px, var(--touch-target));
    height: max(28px, var(--touch-target));
    color: var(--text-muted);
    font-size: var(--text-lg);
    line-height: 1;
  }

  .action:hover,
  .close:hover {
    background: var(--bg-raised);
    color: var(--text);
  }

  .bar {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2px;
    background: var(--text-muted);
    transform-origin: left;
    animation-name: shrink;
    animation-timing-function: linear;
    animation-fill-mode: forwards;
  }

  @keyframes shrink {
    from {
      transform: scaleX(1);
    }
    to {
      transform: scaleX(0);
    }
  }
</style>
