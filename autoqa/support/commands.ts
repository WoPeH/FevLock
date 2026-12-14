// Changes to two WebdriverIO commands, installed for every spec (wdio.conf.ts `before`).
import { currentContext, NATIVE } from './contexts.ts';
import { isSettled } from './gestures.ts';

export function installCommandFixes(): void {
  // isDisplayed() (and so toBeDisplayed()) asks the page's Element.checkVisibility() to count
  // `visibility: hidden` and `opacity: 0`, with option names from Chrome 121. WebView 105 on
  // API 28 knows only the older names and ignores the new ones: there an element hidden that
  // way counted as displayed. Both names are passed.
  browser.overwriteCommand<'isDisplayed', never, true>('isDisplayed', function (original, params) {
    return original({ checkVisibilityCSS: true, checkOpacity: true, ...params } as typeof params);
  }, { attachToElement: true });

  // A WebDriver click is aimed where the element is when the click is sent. A screen or sheet
  // still sliding in moves the element away first (on API 28 a Generate click sent about 40 ms
  // after + went into the add form's 260 ms slide and did nothing). A person waits for the
  // screen to stop: a click waits until its element is still and, when on screen, not covered.
  // After 2 s the click is sent anyway, so a covered element still fails with WebDriver's own
  // message, which names what is on top.
  browser.overwriteCommand<'click', never, true>('click', async function (original, options) {
    if ((await currentContext()) !== NATIVE) {
      await browser.waitUntil(() => isSettled(this), { timeout: 2000, interval: 50 }).catch(() => undefined);
    }
    return original(options);
  }, { attachToElement: true });
}
