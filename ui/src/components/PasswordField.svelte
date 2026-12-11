<script lang="ts">
  // A password input with a show/hide (eye) toggle (US-01 UI notes).

  interface Props {
    id: string;
    label: string;
    value: string;
    testid: string;
    autocomplete?: 'new-password' | 'current-password' | 'off';
    disabled?: boolean;
    invalid?: boolean;
    describedby?: string;
    input?: HTMLInputElement;
  }

  let {
    id,
    label,
    value = $bindable(''),
    testid,
    autocomplete = 'off',
    disabled = false,
    invalid = false,
    describedby,
    input = $bindable(),
  }: Props = $props();

  let visible = $state(false);
</script>

<div class="field">
  <label for={id}>{label}</label>
  <div class="control" class:invalid>
    <input
      {id}
      bind:this={input}
      bind:value
      type={visible ? 'text' : 'password'}
      {autocomplete}
      spellcheck="false"
      autocapitalize="off"
      {disabled}
      aria-invalid={invalid}
      aria-describedby={describedby}
      data-testid={testid}
    />
    <button
      type="button"
      class="eye"
      aria-label={visible ? 'Hide password' : 'Show password'}
      aria-pressed={visible}
      {disabled}
      data-testid="{testid}-toggle"
      onclick={() => (visible = !visible)}
    >
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <path
          d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
        />
        <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.6" />
        {#if visible}
          <path d="M4 4l16 16" stroke="currentColor" stroke-width="1.6" />
        {/if}
      </svg>
    </button>
  </div>
</div>

<style>
  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  label {
    color: var(--text-muted);
    font-size: var(--text-sm);
  }

  .control {
    display: flex;
    align-items: center;
    background: var(--bg-raised);
    border-radius: var(--radius);
    box-shadow: inset 0 0 0 1px transparent;
    transition: box-shadow var(--dur-fast) var(--ease-out);
  }

  .control:focus-within {
    box-shadow: inset 0 0 0 1px var(--accent);
  }

  .control.invalid {
    box-shadow: inset 0 0 0 1px var(--warning);
  }

  input {
    flex: 1;
    min-width: 0;
    height: var(--control-height);
    padding: 0 var(--space-3);
    border: none;
    background: transparent;
    font-family: var(--font-mono);
    letter-spacing: 0.02em;
  }

  input:focus-visible {
    outline: none;
  }

  .eye {
    display: grid;
    place-items: center;
    width: var(--icon-button);
    height: var(--icon-button);
    margin-right: var(--space-1);
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }

  .eye:hover {
    background: var(--bg-hover);
    color: var(--text);
  }
</style>
