import { describe, expect, it } from 'vitest';
import { highlightParts } from './highlight';

const r = (start: number, end: number) => ({ start, end });
const join = (text: string, ranges: ReturnType<typeof r>[]) =>
  highlightParts(text, ranges)
    .map((p) => (p.match ? `[${p.text}]` : p.text))
    .join('');

describe('highlightParts (US-11 AC 4)', () => {
  it('marks the given ranges', () => {
    expect(join('GitHub', [r(0, 3)])).toBe('[Git]Hub');
    expect(join('abcabc', [r(0, 3), r(3, 6)])).toBe('[abcabc]');
    expect(join('my github', [r(3, 6)])).toBe('my [git]hub');
  });

  it('returns the plain text without ranges', () => {
    expect(highlightParts('GitHub', [])).toEqual([{ text: 'GitHub', match: false }]);
    expect(highlightParts('GitHub', undefined)).toEqual([{ text: 'GitHub', match: false }]);
    expect(highlightParts('', [r(0, 1)])).toEqual([]);
  });

  it('uses UTF-16 offsets, as JavaScript strings do', () => {
    expect(join('🔐 Vault key', [r(3, 8)])).toBe('🔐 [Vault] key');
  });

  it('never drops or repeats text for unsorted, overlapping or out-of-range input', () => {
    expect(join('abcdef', [r(3, 5), r(0, 2)])).toBe('[ab]c[de]f');
    expect(join('abcdef', [r(0, 4), r(2, 6)])).toBe('[abcdef]');
    expect(join('abc', [r(2, 99), r(5, 9), r(1, 1)])).toBe('ab[c]');
  });
});
