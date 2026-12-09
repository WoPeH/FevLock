// Tells the Rust side about user input, so it can auto-lock after 5 minutes of
// inactivity (US-03 AC 2). The timer itself runs in Rust (TD-04).

export const ACTIVITY_EVENTS = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart'] as const;

/** Calls `send` at most once per `intervalMs`. */
export function createThrottle(send: () => void, intervalMs = 2000, now: () => number = () => Date.now()) {
  let last = Number.NEGATIVE_INFINITY;
  return () => {
    const t = now();
    if (t - last >= intervalMs) {
      last = t;
      send();
    }
  };
}

export function installActivity(target: Window, send: () => void, intervalMs = 2000): () => void {
  const ping = createThrottle(send, intervalMs);
  for (const name of ACTIVITY_EVENTS) target.addEventListener(name, ping, { passive: true });
  return () => {
    for (const name of ACTIVITY_EVENTS) target.removeEventListener(name, ping);
  };
}
