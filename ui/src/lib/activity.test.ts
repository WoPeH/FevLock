import { describe, expect, it, vi } from 'vitest';
import { createThrottle, installActivity } from './activity';

describe('createThrottle', () => {
  it('sends at most once per interval', () => {
    let now = 1_000;
    const send = vi.fn();
    const ping = createThrottle(send, 2000, () => now);
    ping();
    ping();
    expect(send).toHaveBeenCalledTimes(1);
    now += 1999;
    ping();
    expect(send).toHaveBeenCalledTimes(1);
    now += 1;
    ping();
    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe('installActivity', () => {
  it('pings on keyboard, mouse and touch input (US-03 AC 2)', () => {
    vi.useFakeTimers();
    const send = vi.fn();
    const remove = installActivity(window, send, 2000);
    for (const name of ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart']) {
      vi.advanceTimersByTime(2000);
      window.dispatchEvent(new Event(name));
    }
    expect(send).toHaveBeenCalledTimes(5);
    remove();
    vi.advanceTimersByTime(2000);
    window.dispatchEvent(new Event('keydown'));
    expect(send).toHaveBeenCalledTimes(5);
  });
});
