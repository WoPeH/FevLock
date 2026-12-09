import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toasts, UNDO_MS } from './toasts.svelte';

describe('toasts', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => toasts.clear());

  it('disappears after its duration', () => {
    toasts.show({ kind: 'undo', message: 'Entry deleted', duration: UNDO_MS });
    vi.advanceTimersByTime(UNDO_MS - 1);
    expect(toasts.items).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(toasts.items).toHaveLength(0);
  });

  it('keeps one toast per kind', () => {
    toasts.show({ kind: 'copy', message: 'Username copied', duration: 30_000 });
    toasts.show({ kind: 'copy', message: 'Password copied', duration: 30_000 });
    toasts.show({ kind: 'undo', message: 'Entry deleted', duration: UNDO_MS });
    expect(toasts.items.map((t) => t.message)).toEqual(['Password copied', 'Entry deleted']);
  });

  it('a replaced toast does not remove its successor when its timer fires', () => {
    toasts.show({ kind: 'copy', message: 'first', duration: 1_000 });
    vi.advanceTimersByTime(500);
    toasts.show({ kind: 'copy', message: 'second', duration: 1_000 });
    vi.advanceTimersByTime(600);
    expect(toasts.items.map((t) => t.message)).toEqual(['second']);
  });

  it('dismisses by kind', () => {
    toasts.show({ kind: 'copy', message: 'Password copied', duration: 30_000 });
    toasts.dismissKind('copy');
    expect(toasts.items).toHaveLength(0);
  });
});
