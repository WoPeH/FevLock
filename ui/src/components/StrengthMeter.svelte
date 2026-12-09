<script lang="ts">
  // Weak / Fair / Strong, scored with zxcvbn in Rust (US-01 AC 5, TD-04).
  import type { StrengthReport } from '../lib/api';

  let { report }: { report: StrengthReport | null } = $props();

  const levels = { Weak: 1, Fair: 2, Strong: 3 } as const;
  const level = $derived(report ? levels[report.strength] : 0);
</script>

<div
  class="meter"
  data-testid="create-strength"
  data-strength={report?.strength ?? 'none'}
  aria-live="polite"
>
  <div class="bars" aria-hidden="true">
    {#each [1, 2, 3] as bar (bar)}
      <span class="bar" class:on={bar <= level} class:weak={level === 1}></span>
    {/each}
  </div>
  <span class="label">{report ? report.strength : ' '}</span>
</div>

<style>
  .meter {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: 18px;
  }

  .bars {
    display: flex;
    flex: 1;
    gap: var(--space-1);
  }

  .bar {
    flex: 1;
    height: 4px;
    border-radius: 2px;
    background: var(--bg-hover);
    transition: background-color var(--dur) var(--ease-out);
  }

  .bar.on {
    background: var(--accent);
  }

  .bar.on.weak {
    background: var(--warning);
  }

  .label {
    min-width: 48px;
    color: var(--text-muted);
    font-size: var(--text-sm);
    text-align: right;
  }
</style>
