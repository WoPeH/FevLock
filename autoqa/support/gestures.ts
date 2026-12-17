// Touch gestures on WebView elements, sent as native gestures at the element's screen position.
// W3C touch actions inside the WebView don't trigger the long-press menu (plan, spike SP4).
import { adb } from './adb.ts';
import { inNative } from './contexts.ts';

type Rect = { left: number; top: number; width: number; height: number };

/** Where the app's WebView is on the screen, in physical pixels. The native tree can hold two
 *  WebView nodes; the app's is the largest. */
export async function webViewBounds(): Promise<{ x: number; y: number; width: number; height: number }> {
  return inNative(async () => {
    let best = { x: 0, y: 0, width: 0, height: 0 };
    for (const wv of await $$('//android.webkit.WebView')) {
      const [loc, size] = [await wv.getLocation(), await wv.getSize()];
      if (size.width * size.height > best.width * best.height) best = { ...loc, ...size };
    }
    return best;
  });
}

/** Where the WebView's top left corner is on the screen (`webViewBounds`). */
export type WebViewOrigin = { x: number; y: number };

/** Screen rectangle (physical pixels) of a WebView element. Call in the WebView context. */
async function screenRect(el: WebdriverIO.Element, knownOrigin?: WebViewOrigin): Promise<Rect> {
  const css = await driver.execute((e: HTMLElement) => {
    const b = e.getBoundingClientRect();
    return { x: b.x, y: b.y, w: b.width, h: b.height, dpr: window.devicePixelRatio };
  }, el as unknown as HTMLElement);
  const origin = knownOrigin ?? (await webViewBounds());
  return {
    left: Math.round(origin.x + css.x * css.dpr),
    top: Math.round(origin.y + css.y * css.dpr),
    width: Math.round(css.w * css.dpr),
    height: Math.round(css.h * css.dpr),
  };
}

/** A finger swipe across the element; up and down scroll it. It starts inside the element, 15 %
 *  in from its side, as a finger does: with gesture navigation a swipe from the screen's edge is
 *  Android's back or home gesture, and UiAutomator2 would start at the very edge of the area.
 *  The swipe covers about half the element. */
export async function swipe(el: WebdriverIO.Element, direction: 'left' | 'right' | 'up' | 'down'): Promise<void> {
  await sendReaching(el, 'swipe', (rect) => {
    const across = direction === 'left' || direction === 'right';
    const inset = Math.round((across ? rect.width : rect.height) * 0.15);
    const area = across
      ? { ...rect, left: rect.left + inset, width: rect.width - 2 * inset }
      : { ...rect, top: rect.top + inset, height: rect.height - 2 * inset };
    return inNative(() => driver.execute('mobile: swipeGesture', { ...area, direction, percent: 0.75, speed: 2500 }));
  });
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

/** Whether the screen has settled around the element, as a person waits for it to: the element
 *  did not move over one frame and, when its centre is on screen, nothing covers it there (such
 *  as a screen still sliding away after Back). Call in the WebView context. */
export async function isSettled(el: WebdriverIO.Element): Promise<boolean> {
  return driver.execute(async (e: HTMLElement) => {
    const a = e.getBoundingClientRect();
    await new Promise(requestAnimationFrame);
    const b = e.getBoundingClientRect();
    if (a.x !== b.x || a.y !== b.y) return false;
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return true;
    const hit = document.elementFromPoint(x, y);
    return hit !== null && e.contains(hit);
  }, el as unknown as HTMLElement);
}

/** Waits until a finger at the element's centre would land on it (see `isSettled`). */
async function untilTouchable(el: WebdriverIO.Element, what: string): Promise<void> {
  await browser.waitUntil(async () => (await isOnScreen(el)) && isSettled(el), {
    timeout: 5000,
    timeoutMsg: `The ${what} target stays covered or keeps moving`,
  });
}

/** Whether the element's centre is inside the WebView's visible area. Call in the WebView context. */
export async function isOnScreen(el: WebdriverIO.Element): Promise<boolean> {
  return driver.execute((e: HTMLElement) => {
    const r = e.getBoundingClientRect();
    const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
    return x >= 0 && y >= 0 && x < innerWidth && y < innerHeight;
  }, el as unknown as HTMLElement);
}

/** Sends a native gesture on the element and returns the time (`Date.now()`) it was sent.
 *  A touch the page never saw went to something on top of the element: another window (such
 *  as the Play Store window `autoqa:emulator` closes), a system overlay (such as the clipboard
 *  preview) or another element. The test stops there and names the focused window, rather than
 *  failing later for a reason that is hard to see. */
async function sendReaching(el: WebdriverIO.Element, what: string, gesture: (r: Rect) => Promise<unknown>): Promise<number> {
  await untilTouchable(el, what);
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
 *  wait, so the tap itself is the only thing left to do. Inside an app timer, pass the
 *  WebView's origin taken before the timer started: the native lookup waits for the screen to
 *  be still, and an animation such as the Undo toast's bar made it take 2–3 s on a CI runner. */
export async function tapPoint(el: WebdriverIO.Element, origin?: WebViewOrigin): Promise<ScreenPoint> {
  const r = await screenRect(el, origin);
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
