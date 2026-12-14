// Touch gestures on WebView elements, sent as native gestures at the element's screen position.
// W3C touch actions inside the WebView don't trigger the long-press menu (plan, spike SP4).
import { adb } from './adb.ts';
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

/** Runs a native gesture and tells whether the page saw a finger go down on the element. */
async function reachesPage(el: WebdriverIO.Element, gesture: () => Promise<unknown>): Promise<boolean> {
  await driver.execute((e: HTMLElement) => {
    const w = window as unknown as { autoqaTouched?: boolean };
    w.autoqaTouched = false;
    e.addEventListener('pointerdown', () => { w.autoqaTouched = true; }, { capture: true, once: true });
  }, el as unknown as HTMLElement);
  await gesture();
  return driver.execute(() => (window as unknown as { autoqaTouched?: boolean }).autoqaTouched === true);
}

/** Sends a native gesture on the element and returns the time (`Date.now()`) it was sent.
 *  A touch the page never saw went to something on top of the element: another window (such
 *  as the Play Store window `autoqa:emulator` closes) or another element. The test stops there
 *  and names the focused window, rather than failing later for a reason that is hard to see. */
async function sendReaching(el: WebdriverIO.Element, what: string, gesture: (r: Rect) => Promise<unknown>): Promise<number> {
  const r = await screenRect(el);
  const at = Date.now();
  if (await reachesPage(el, () => gesture(r))) return at;
  const focus = adb.shell('dumpsys window').match(/mCurrentFocus=(.*)/)?.[1] ?? 'unknown';
  throw new Error(`The ${what} never reached the element. Window in focus: ${focus}`);
}

/** A finger held on the element. */
export async function longPress(el: WebdriverIO.Element, ms = 800): Promise<void> {
  await sendReaching(el, 'long-press', (r) => inNative(() =>
    driver.execute('mobile: longClickGesture', { x: r.left + r.width / 2, y: r.top + r.height / 2, duration: ms })));
}

/** A native tap on the element's centre, like a finger; returns when it was sent. */
export async function tap(el: WebdriverIO.Element): Promise<number> {
  return sendReaching(el, 'tap', (r) => inNative(() =>
    driver.execute('mobile: clickGesture', { x: r.left + r.width / 2, y: r.top + r.height / 2 })));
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

/** A finger drag across an element along its middle, from one fraction of its width to another.
 *  Fractions below 0 or above 1 end past the edge, to be sure a slider reaches its end. */
export async function dragAcross(el: WebdriverIO.Element, from: number, to: number): Promise<void> {
  const r = await screenRect(el);
  const x = (f: number) => Math.max(0, Math.round(r.left + r.width * f));
  const y = Math.round(r.top + r.height / 2);
  await inNative(() => driver.execute('mobile: dragGesture', { startX: x(from), startY: y, endX: x(to), endY: y, speed: 1500 }));
}

/** A finger press held for `holdMs`, then released, at a screen point. Unlike `tapAt` (a quick
 *  tap), it lets the page change under the finger before it lifts, as a slow tap does. */
export async function pressAt(point: ScreenPoint, holdMs: number): Promise<void> {
  await inNative(() => driver.action('pointer', { parameters: { pointerType: 'touch' } })
    .move({ x: Math.round(point.x), y: Math.round(point.y) }).down().pause(holdMs).up().perform());
}
