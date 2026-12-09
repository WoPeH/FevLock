import { describe, expect, it } from 'vitest';
import { formatSavedAt } from './format';

describe('formatSavedAt', () => {
  it('formats as day, month and 24-hour time', () => {
    const local = new Date(2026, 11, 8, 14, 32).toISOString();
    expect(formatSavedAt(local, 'en-GB')).toBe('8 Dec, 14:32');
  });

  it('returns unparseable text unchanged', () => {
    expect(formatSavedAt('not a date')).toBe('not a date');
  });
});
