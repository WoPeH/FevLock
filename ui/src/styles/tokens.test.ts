// US-14 AC 4: text contrast meets WCAG AA (4.5:1) on every background it is used on.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Vitest does not load CSS, so read the file directly (tests run from ui/).
const css = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8');

function token(name: string): string {
  const match = css.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`));
  if (!match) throw new Error(`token --${name} not found or not a 6-digit hex colour`);
  return match[1];
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = ['text', 'text-muted', 'accent', 'warning', 'pw-digit', 'pw-symbol'];
const BACKGROUNDS = ['bg-app', 'bg-panel', 'bg-raised', 'bg-hover'];

describe('colour tokens', () => {
  it('computes known contrast ratios', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });

  for (const fg of TEXT) {
    for (const bg of BACKGROUNDS) {
      it(`--${fg} on --${bg} is at least 4.5:1`, () => {
        expect(contrast(token(fg), token(bg))).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  for (let i = 1; i <= 8; i++) {
    it(`--text on --avatar-${i} is at least 4.5:1`, () => {
      expect(contrast(token('text'), token(`avatar-${i}`))).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('highlighted search text is at least 4.5:1 (US-11 AC 4)', () => {
    expect(contrast(token('text'), token('mark'))).toBeGreaterThanOrEqual(4.5);
  });

  it('text on the primary button is at least 4.5:1', () => {
    expect(contrast(token('on-accent'), token('accent'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('on-accent'), token('accent-hover'))).toBeGreaterThanOrEqual(4.5);
  });
});
