<script lang="ts">
  let { label, testid }: { label: string; testid?: string } = $props();
</script>

<span class="spinner" role="status" data-testid={testid}>
  <span class="ring" aria-hidden="true"></span>
  <span class="text">{label}</span>
</span>

<style>
  .spinner {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--text-muted);
    font-size: var(--text-sm);
  }

  .ring {
    width: 14px;
    height: 14px;
    border: 2px solid var(--bg-hover);
    border-top-color: var(--accent);
    border-radius: 50%;
    animation: spin 700ms linear infinite;
  }
</style>
