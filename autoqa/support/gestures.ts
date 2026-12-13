// Touch gestures on WebView elements, sent as native gestures at the element's screen position.
// W3C touch actions inside the WebView don't trigger the long-press menu (plan, spike SP4).
import { inNative } from './contexts.ts';

type Rect = { left: number; top: number; width: number; height: number };

/** Screen rectangle (physical pixels) of a WebView element. Call in the WebView context. */
async function screenRect(el: WebdriverIO.Element): Promise<Rect> {
  const css = await driver.execute((e: HTMLElement) => {
    const b = e.getBoundingClientRect();
    return { x: b.x, y: b.y, w: b.width, h: b.height, dpr: window.devicePixelRatio };
  }, el as unknown as HTMLElement);
  // The native tree holds two WebView nodes; the app's is the largest.
  const origin = await inNative(async () => {
    let best = { x: 0, y: 0, area: -1 };
    for (const wv of await $$('//android.webkit.WebView')) {
      const [loc, size] = [await wv.getLocation(), await wv.getSize()];
      if (size.width * size.height > best.area) best = { ...loc, area: size.width * size.height };
    }
    return best;
  });
  return {
    left: Math.round(origin.x + css.x * css.dpr),
    top: Math.round(origin.y + css.y * css.dpr),
    width: Math.round(css.w * css.dpr),
    height: Math.round(css.h * css.dpr),
  };
}

export async function swipe(el: WebdriverIO.Element, direction: 'left' | 'right'): Promise<void> {
  const rect = await screenRect(el);
  await inNative(() => driver.execute('mobile: swipeGesture', { ...rect, direction, percent: 0.75, speed: 2500 }));
}

export async function longPress(el: WebdriverIO.Element, ms = 800): Promise<void> {
  const r = await screenRect(el);
  await inNative(() => driver.execute('mobile: longClickGesture', { x: r.left + r.width / 2, y: r.top + r.height / 2, duration: ms }));
}

export type ScreenPoint = { x: number; y: number };

/** The screen point a native tap on this element hits (its centre). Get it before a timed
 *  wait, so the tap itself is the only thing left to do. */
export async function tapPoint(el: WebdriverIO.Element): Promise<ScreenPoint> {
  const r = await screenRect(el);
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** A native tap, like a finger. A WebDriver click in the WebView can take over a second to
 *  land on this emulator; a native tap takes a fraction of that. */
export async function tapAt(point: ScreenPoint): Promise<void> {
  await inNative(() => driver.execute('mobile: clickGesture', point));
}
