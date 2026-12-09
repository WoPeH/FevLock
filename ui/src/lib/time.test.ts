import { describe, expect, it } from 'vitest';
import { fullTime, relativeTime } from './time';

const NOW = Date.parse('2026-12-09T12:00:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const MIN = 60_000;
const DAY = 86_400_000;

describe('relativeTime (US-04 AC 2)', () => {
  it.each([
    [10_000, 'just now'],
    [5 * MIN, '5m ago'],
    [3 * 60 * MIN, '3h ago'],
    [3 * DAY, '3d ago'],
    [15 * DAY, '2w ago'],
  ])('%i ms ago → %s', (ms, text) => {
    expect(relativeTime(ago(ms), NOW)).toBe(text);
  });

  it('shows a date after five weeks, with the year only when it differs', () => {
    expect(relativeTime('2026-03-17T09:00:00Z', NOW)).toBe('17 Mar');
    expect(relativeTime('2024-12-27T09:00:00Z', NOW)).toBe('27 Dec 2024');
  });

  it('treats future times (clock skew) as just now and bad input as empty', () => {
    expect(relativeTime(ago(-5 * MIN), NOW)).toBe('just now');
    expect(relativeTime('not a date', NOW)).toBe('');
  });
});

describe('fullTime', () => {
  it('formats day, month, year and a 24 h time', () => {
    const text = fullTime('2026-12-08T14:32:00');
    expect(text).toContain('8 Dec 2026');
    expect(text).toContain('14:32');
  });
});
