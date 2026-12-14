<script lang="ts">
  // The password generator (US-10). Passwords are made in Rust from OsRng (AC 6); the
  // result is shown here, which TD-03 allows. Options start from the defaults every
  // time it opens (AC 7). On Android it is a bottom sheet over the dimmed form (AC 1).
  import { onMount } from 'svelte';
  import { scale, fade, fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import Button from './Button.svelte';
  import Icon from './Icon.svelte';
  import { api, GENERATOR_DEFAULTS, toCommandError, type GeneratorOptions } from '../lib/api';
  import { prefersReducedMotion } from '../lib/motion';
  import { isAndroid } from '../lib/platform';

  interface Props {
    onuse: (password: string) => void;
    onclose: () => void;
    /** Clicks on this element (the Generate button) don't count as "outside". */
    anchor?: HTMLElement;
  }

  let { onuse, onclose, anchor }: Props = $props();

  const sheet = isAndroid;

  const SETS = [
    { key: 'upper', label: 'A–Z' },
    { key: 'lower', label: 'a–z' },
    { key: 'digits', label: '0–9' },
    { key: 'symbols', label: '!@#' },
  ] as const;

  let options = $state<GeneratorOptions>({ ...GENERATOR_DEFAULTS });
  let password = $state('');
  let error = $state<string | null>(null);
  let root: HTMLDivElement;
  let backdrop = $state<HTMLDivElement>();
  let request = 0;

  const activeSets = $derived(SETS.filter((charset) => options[charset.key]).length);
  const chars = $derived(
    [...password].map((ch) => ({
      ch,
      kind: /[0-9]/.test(ch) ? 'digit' : /[A-Za-z]/.test(ch) ? 'letter' : 'symbol',
    })),
  );

  async function generate() {
    const mine = ++request;
    try {
      const next = await api.generatePassword({ ...options });
      if (mine === request) {
        password = next;
        error = null;
      }
    } catch (e) {
      if (mine === request) error = toCommandError(e).message;
    }
  }

  // Any option change updates the preview at once (AC 4).
  $effect(() => {
    void options.length;
    void options.upper;
    void options.lower;
    void options.digits;
    void options.symbols;
    void generate();
  });

  onMount(() => {
    // The slider, not "Use password": that button is disabled until the first
    // password arrives, and focusing a disabled button loses focus.
    root.querySelector<HTMLInputElement>('input[type="range"]')?.focus();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      // The sheet's backdrop closes on its own click instead (see below).
      if (!root.contains(target) && !anchor?.contains(target) && target !== backdrop) onclose();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  });

  function onkeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onclose();
    }
  }

  function pop(node: Element) {
    if (prefersReducedMotion()) return fade(node, { duration: 100 });
    return sheet
      ? fly(node, { y: '100%', duration: 220, easing: cubicOut, opacity: 1 })
      : scale(node, { start: 0.96, duration: 150, easing: cubicOut });
  }
</script>

{#if sheet}
  <!-- A tap outside closes the sheet and stops there: it must not also reach the form
       under the finger. So the backdrop takes the whole tap and closes on its click. -->
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div
    class="backdrop"
    aria-hidden="true"
    data-testid="generator-backdrop"
    data-modal-backdrop
    bind:this={backdrop}
    onclick={(event) => {
      event.preventDefault();
      event.stopPropagation();
      onclose();
    }}
    transition:fade={{ duration: 150 }}
  ></div>
{/if}
<div
  class="popover"
  class:sheet
  role="dialog"
  aria-label="Generate password"
  tabindex="-1"
  data-testid="generator"
  bind:this={root}
  {onkeydown}
  transition:pop
>
  <div class="preview" data-testid="generator-preview" aria-live="polite">
    {#each chars as c, i (i)}<span class={c.kind}>{c.ch}</span>{/each}
  </div>

  <div class="length">
    <label for="generator-length">Length</label>
    <input
      id="generator-length"
      type="range"
      min="8"
      max="64"
      step="1"
      bind:value={options.length}
      data-testid="generator-length"
    />
    <output for="generator-length" data-testid="generator-length-value">{options.length}</output>
  </div>

  <div class="sets" role="group" aria-label="Character sets">
    {#each SETS as charset (charset.key)}
      {@const last = options[charset.key] && activeSets === 1}
      <label class="toggle" class:on={options[charset.key]} class:locked={last} title={last ? 'At least one set must stay on' : undefined}>
        <input
          type="checkbox"
          bind:checked={options[charset.key]}
          disabled={last}
          data-testid="generator-{charset.key}"
        />
        {charset.label}
      </label>
    {/each}
  </div>

  {#if error}
    <p class="error" role="alert" data-testid="generator-error">{error}</p>
  {/if}

  <div class="buttons">
    <Button variant="ghost" testid="generator-regenerate" onclick={() => void generate()}>
      <Icon name="refresh" size={14} /> Regenerate
    </Button>
    <button
      type="button"
      class="use"
      disabled={!password}
      data-testid="generator-use"
      onclick={() => onuse(password)}
    >
      Use password
    </button>
  </div>
</div>

<style>
  .popover {
    position: absolute;
    top: calc(100% + var(--space-1));
    left: 0;
    right: 0;
    z-index: 5;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-4);
    border-radius: var(--radius-lg);
    background: var(--bg-hover);
    box-shadow: 0 12px 32px rgb(0 0 0 / 0.5);
    transform-origin: top center;
  }

  /* ----- Android: bottom sheet over the dimmed form (AC 1) ----- */

  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 19;
    background: rgb(0 0 0 / 0.5);
    /* The form doesn't scroll under the dimming. */
    touch-action: none;
  }

  .popover.sheet {
    position: fixed;
    top: auto;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: 20;
    padding: var(--space-5) var(--space-4);
    border-radius: 16px 16px 0 0;
    background: var(--bg-panel);
    box-shadow: 0 -10px 28px rgb(0 0 0 / 0.5);
  }

  .preview {
    min-height: 44px;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius);
    background: var(--bg-app);
    font-family: var(--font-mono);
    line-height: 1.6;
    overflow-wrap: anywhere;
    user-select: text;
  }

  .digit {
    color: var(--pw-digit);
  }

  .symbol {
    color: var(--pw-symbol);
  }

  .length {
    display: grid;
    grid-template-columns: auto 1fr 2.5ch;
    align-items: center;
    gap: var(--space-3);
    color: var(--text-muted);
    font-size: var(--text-sm);
  }

  input[type='range'] {
    min-height: var(--touch-target);
    accent-color: var(--accent);
  }

  output {
    color: var(--text);
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .sets {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: var(--space-1);
  }

  .toggle {
    position: relative;
    display: grid;
    place-items: center;
    height: var(--small-control);
    border-radius: var(--radius-sm);
    background: var(--bg-raised);
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    cursor: pointer;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }

  .toggle:hover {
    color: var(--text);
  }

  .toggle.on {
    background: var(--accent-soft);
    box-shadow: inset 0 0 0 1px var(--accent);
    color: var(--text);
  }

  .toggle.locked {
    cursor: not-allowed;
  }

  .toggle:has(input:focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .toggle input {
    position: absolute;
    opacity: 0;
    pointer-events: none;
  }

  .error {
    color: var(--warning);
    font-size: var(--text-sm);
  }

  .buttons {
    display: flex;
    justify-content: space-between;
  }

  .use {
    min-height: var(--button-height);
    padding: 0 var(--space-4);
    border: none;
    border-radius: var(--radius);
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 550;
    cursor: pointer;
  }

  .use:hover:not(:disabled) {
    background: var(--accent-hover);
  }

  .use:disabled {
    opacity: 0.45;
    cursor: default;
  }
</style>
