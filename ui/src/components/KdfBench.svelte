<script lang="ts">
  // Spike S1 (technical-decisions.md): Argon2 timings on this device. Only in builds made
  // with `npm run android:speed-test`; never in a normal build.
  import Button from './Button.svelte';
  import Spinner from './Spinner.svelte';
  import { api, type KdfBenchmark } from '../lib/api';

  let running = $state(false);
  let result = $state<KdfBenchmark | null>(null);
  let error = $state<string | null>(null);

  async function run() {
    running = true;
    error = null;
    try {
      result = await api.kdfBenchmark();
    } catch (e) {
      error = (e as { message: string }).message;
    } finally {
      running = false;
    }
  }

  const seconds = (ms: number) => (ms / 1000).toFixed(2);
</script>

<section class="bench" data-testid="kdf-bench">
  {#if running}
    <Spinner label="Measuring… (about 10 s)" testid="kdf-bench-running" />
  {:else}
    <Button variant="link" testid="kdf-bench-run" onclick={run}>Test unlock speed</Button>
  {/if}
  {#if result}
    <table data-testid="kdf-bench-result">
      <thead>
        <tr><th>Memory</th><th>Passes</th><th>Lanes</th><th>Time</th></tr>
      </thead>
      <tbody>
        {#each result.timings as t, i (i)}
          <tr>
            <td>{t.memoryMib} MiB</td>
            <td>{t.iterations}</td>
            <td>{t.parallelism}</td>
            <td>{seconds(t.millis)} s</td>
          </tr>
        {/each}
      </tbody>
    </table>
    <p class="note">First row: the current default. CPU threads: {result.cpuThreads}.</p>
  {/if}
  {#if error}
    <p class="note error" role="alert">{error}</p>
  {/if}
</section>

<style>
  .bench {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-sm);
  }

  table {
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }

  th,
  td {
    padding: 2px var(--space-2);
    text-align: right;
  }

  th {
    color: var(--text-muted);
    font-weight: 500;
  }

  .note {
    color: var(--text-muted);
  }

  .error {
    color: var(--warning);
  }
</style>
