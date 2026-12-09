<script lang="ts">
  let { size = 48 }: { size?: number } = $props();
</script>

<svg class="logo" viewBox="0 0 1024 1024" width={size} height={size} aria-hidden="true">
  <rect x="32" y="32" width="960" height="960" rx="220" class="bg" />
  <path d="M352 448v-96a160 160 0 0 1 320 0v96" class="shackle" />
  <rect x="272" y="440" width="480" height="360" rx="64" class="body" />
  <circle cx="512" cy="584" r="44" class="hole" />
  <rect x="490" y="600" width="44" height="96" rx="22" class="hole" />
</svg>

<style>
  .bg,
  .hole {
    fill: var(--bg-raised);
  }
  .shackle {
    fill: none;
    stroke: var(--accent);
    stroke-width: 72;
    stroke-linecap: round;
  }
  .body {
    fill: var(--accent);
  }
</style>
