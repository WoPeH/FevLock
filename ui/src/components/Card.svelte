<script lang="ts">
  // One centred card on a dark background, with nothing else on screen (US-01 UI notes).
  import type { Snippet } from 'svelte';

  let { testid, children }: { testid: string; children: Snippet } = $props();
</script>

<div class="stage">
  <section class="card" data-testid={testid}>
    {@render children()}
  </section>
</div>

<style>
  .stage {
    display: grid;
    place-items: center;
    height: 100%;
    padding: var(--space-5);
    overflow: auto;
  }

  .card {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    width: min(var(--card-width), 100%);
    padding: var(--space-6) var(--space-5);
    border-radius: var(--radius-lg);
    background: var(--bg-panel);
  }

  /* Phones (US-16 AC 7, from 360 dp): less space around the card. */
  @media (max-width: 480px) {
    .stage {
      padding: var(--space-3);
    }

    .card {
      padding: var(--space-5) var(--space-4);
    }
  }
</style>
