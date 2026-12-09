import { describe, expect, it } from 'vitest';
import { avatarColour, avatarIndex, avatarLetter } from './avatar';

describe('letter avatars (US-04 AC 2)', () => {
  it('uses the first letter, upper-cased', () => {
    expect(avatarLetter('github')).toBe('G');
    expect(avatarLetter('  netflix')).toBe('N');
    expect(avatarLetter('ünïcode')).toBe('Ü');
    expect(avatarLetter('東京 Wi-Fi')).toBe('東');
    expect(avatarLetter('')).toBe('?');
  });

  it('keeps an emoji or a combined letter whole', () => {
    expect(avatarLetter('👩‍💻 Work laptop')).toBe('👩‍💻');
    expect(avatarLetter('éclair')).toBe('É');
  });

  it('picks the same colour for the same title, ignoring case and spaces', () => {
    expect(avatarIndex('GitHub')).toBe(avatarIndex(' github '));
    expect(avatarColour('GitHub')).toBe(`var(--avatar-${avatarIndex('GitHub')})`);
  });

  it('spreads titles over all eight colours', () => {
    const used = new Set(Array.from({ length: 200 }, (_, i) => avatarIndex(`Entry ${i}`)));
    expect([...used].sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});
