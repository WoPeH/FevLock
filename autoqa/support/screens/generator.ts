// The password generator (US-10), opened by Generate in the add / edit form.
import { dragAcross } from '../gestures.ts';
import { byTestId } from '../selectors.ts';

export type CharSet = 'upper' | 'lower' | 'digits' | 'symbols';
export const CHARSETS: CharSet[] = ['upper', 'lower', 'digits', 'symbols'];

export const generator = {
  root: () => byTestId('generator'),
  preview: () => byTestId('generator-preview'),
  length: () => byTestId('generator-length'),
  lengthValue: () => byTestId('generator-length-value'),
  upper: () => byTestId('generator-upper'),
  lower: () => byTestId('generator-lower'),
  digits: () => byTestId('generator-digits'),
  symbols: () => byTestId('generator-symbols'),
  regenerate: () => byTestId('generator-regenerate'),
  use: () => byTestId('generator-use'),
  /** A set's checkbox: read its state here. It is invisible; tap `toggle(set)` instead. */
  checkbox: (set: CharSet) => byTestId(`generator-${set}`),
  /** The visible toggle around a set's checkbox: what a finger taps. */
  toggle: (set: CharSet) => byTestId(`generator-${set}`).parentElement(),

  /** The password in the preview. */
  async password(): Promise<string> {
    return (await this.preview().getProperty('textContent')) as string;
  },

  /** Waits until the preview shows a password other than `before`, and returns it. */
  async nextPassword(before: string): Promise<string> {
    await browser.waitUntil(async () => (await this.password()) !== before, {
      timeout: 5000,
      timeoutMsg: 'The preview did not change',
    });
    return this.password();
  },

  /** Drags the length slider to its end with a finger, and waits for the number to follow. */
  async dragLength(to: 'min' | 'max'): Promise<void> {
    const slider = await this.length();
    const value = Number(await slider.getValue());
    await dragAcross(slider, (value - 8) / 56, to === 'max' ? 1.05 : -0.05);
    await expect(this.lengthValue()).toHaveText(to === 'max' ? '64' : '8');
  },
};
