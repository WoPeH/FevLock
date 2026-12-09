import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import GeneratorPopover from './GeneratorPopover.svelte';
import { fakeBackend } from '../test/ipc';
import type { GeneratorOptions } from '../lib/api';

/** A fake generator that encodes the options, so tests can see what was asked for. */
function fakeGenerate({ options }: Record<string, unknown>) {
  const o = options as GeneratorOptions;
  const sets = `${o.upper ? 'A' : ''}${o.lower ? 'a' : ''}${o.digits ? '1' : ''}${o.symbols ? '!' : ''}`;
  return `${sets}-${o.length}`.padEnd(o.length, 'x');
}

function setup() {
  const calls = fakeBackend({ generate_password: fakeGenerate });
  const props = { onuse: vi.fn(), onclose: vi.fn() };
  render(GeneratorPopover, { props });
  return { calls, props, user: userEvent.setup() };
}

const preview = () => screen.getByTestId('generator-preview').textContent ?? '';

describe('GeneratorPopover (US-10)', () => {
  it('opens with a password made from the defaults (AC 1, AC 2)', async () => {
    const { calls } = setup();
    await waitFor(() => expect(preview()).toMatch(/^Aa1!-20/));
    expect(calls[0].args.options).toEqual({ length: 20, upper: true, lower: true, digits: true, symbols: true });
    expect(screen.getByTestId('generator-length')).toHaveValue('20');
  });

  it('turns a set off by clicking its toggle (AC 3, AC 4)', async () => {
    const { user } = setup();
    await waitFor(() => expect(preview()).toMatch(/^Aa1!/));
    await user.click(screen.getByText('0–9'));
    expect(screen.getByTestId('generator-digits')).not.toBeChecked();
    await waitFor(() => expect(preview()).toMatch(/^Aa!-20/));
    await user.click(screen.getByText('0–9'));
    await waitFor(() => expect(preview()).toMatch(/^Aa1!-20/));
  });

  it('keeps the last active set on (AC 3)', async () => {
    const { user } = setup();
    for (const label of ['A–Z', 'a–z', '0–9']) await user.click(screen.getByText(label));
    const symbols = screen.getByTestId('generator-symbols');
    expect(symbols).toBeChecked();
    expect(symbols).toBeDisabled();
    await user.click(screen.getByText('!@#'));
    expect(symbols).toBeChecked();
    await waitFor(() => expect(preview()).toMatch(/^!-20/));
  });

  it('changes the length with the slider, 8 to 64 (AC 3)', async () => {
    setup();
    const slider = screen.getByTestId('generator-length');
    expect(slider).toHaveAttribute('min', '8');
    expect(slider).toHaveAttribute('max', '64');
    expect(slider).toHaveFocus();
    // jsdom can't drag a range input; set the value as the browser would.
    await fireEvent.input(slider, { target: { value: '64' } });
    await waitFor(() => expect(screen.getByTestId('generator-length-value')).toHaveTextContent('64'));
    await waitFor(() => expect(preview()).toMatch(/^Aa1!-64/));
  });

  it('regenerates and uses the password (AC 4, AC 5)', async () => {
    const { calls, props, user } = setup();
    await waitFor(() => expect(preview()).not.toBe(''));
    await user.click(screen.getByTestId('generator-regenerate'));
    await waitFor(() => expect(calls.filter((c) => c.cmd === 'generate_password')).toHaveLength(2));
    await user.click(screen.getByTestId('generator-use'));
    expect(props.onuse).toHaveBeenCalledWith(preview());
  });

  it('closes with Esc', async () => {
    const { props, user } = setup();
    await user.keyboard('{Escape}');
    expect(props.onclose).toHaveBeenCalledOnce();
  });
});
