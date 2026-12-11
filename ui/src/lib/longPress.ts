// Long-press on touch screens (US-16 AC 6, US-12 AC 4): opens the same menu as a right
// click on desktop. Mouse and pen are left alone; they have the right-click menu.

/** How long a finger must rest, and how far it may drift, for a long-press. */
export const LONG_PRESS_MS = 500;
export const LONG_PRESS_SLOP = 10;

export interface LongPressOptions {
  /** Where the finger is, in client coordinates. */
  onlongpress: (x: number, y: number) => void;
  /** Off: the element behaves as if the action wasn't there. */
  enabled?: boolean;
}

export function longPress(node: HTMLElement, options: LongPressOptions) {
  let current = options;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let start: { x: number; y: number; id: number } | null = null;
  /** The click that follows a long-press must not also open or select. */
  let swallowClickUntil = 0;
  /** A touch started here recently: the browser's own long-press menu is ours now. */
  let touchUntil = 0;

  function cancel() {
    clearTimeout(timer);
    timer = undefined;
    start = null;
  }

  function onpointerdown(event: PointerEvent) {
    if (current.enabled === false || event.pointerType !== 'touch' || !event.isPrimary) return;
    touchUntil = event.timeStamp + 2000;
    start = { x: event.clientX, y: event.clientY, id: event.pointerId };
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!start) return;
      const { x, y } = start;
      cancel();
      swallowClickUntil = performance.now() + 800;
      current.onlongpress(x, y);
    }, LONG_PRESS_MS);
  }

  function onpointermove(event: PointerEvent) {
    if (!start || event.pointerId !== start.id) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > LONG_PRESS_SLOP) cancel();
  }

  function onclick(event: MouseEvent) {
    if (performance.now() < swallowClickUntil) {
      swallowClickUntil = 0;
      event.preventDefault();
      event.stopPropagation();
    }
  }

  function oncontextmenu(event: MouseEvent) {
    // Android's WebView sends its own contextmenu on a long-press; ours already ran.
    if (current.enabled !== false && event.timeStamp < touchUntil) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  node.addEventListener('pointerdown', onpointerdown);
  node.addEventListener('pointermove', onpointermove);
  node.addEventListener('pointerup', cancel);
  node.addEventListener('pointercancel', cancel);
  node.addEventListener('click', onclick, true);
  node.addEventListener('contextmenu', oncontextmenu, true);

  return {
    update(next: LongPressOptions) {
      current = next;
      if (next.enabled === false) cancel();
    },
    destroy() {
      cancel();
      node.removeEventListener('pointerdown', onpointerdown);
      node.removeEventListener('pointermove', onpointermove);
      node.removeEventListener('pointerup', cancel);
      node.removeEventListener('pointercancel', cancel);
      node.removeEventListener('click', onclick, true);
      node.removeEventListener('contextmenu', oncontextmenu, true);
    },
  };
}
