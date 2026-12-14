<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';

  interface Props extends HTMLButtonAttributes {
    variant?: 'primary' | 'secondary' | 'ghost' | 'link';
    testid?: string;
    children: Snippet;
  }

  let { variant = 'secondary', type = 'button', testid, children, ...rest }: Props = $props();
</script>

<button {type} class="btn {variant}" data-testid={testid} {...rest}>
  {@render children()}
</button>

<style>
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    min-height: var(--button-height);
    padding: 0 var(--space-4);
    border: none;
    border-radius: var(--radius);
    font-weight: 550;
    cursor: pointer;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      opacity var(--dur-fast) var(--ease-out);
  }

  .btn:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .primary {
    background: var(--accent);
    color: var(--on-accent);
  }
  .primary:not(:disabled):hover {
    background: var(--accent-hover);
  }

  .secondary {
    background: var(--bg-raised);
    color: var(--text);
  }
  .secondary:not(:disabled):hover {
    background: var(--bg-hover);
  }

  .ghost {
    background: transparent;
    color: var(--text);
  }
  .ghost:not(:disabled):hover {
    background: var(--bg-hover);
  }

  .link {
    min-height: var(--touch-target);
    padding: var(--space-1) var(--space-2);
    background: transparent;
    color: var(--accent);
    font-weight: 500;
  }
  .link:not(:disabled):hover {
    background: var(--accent-soft);
  }
</style>
