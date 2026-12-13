// The app is HTML in a WebView; pickers, system back and Recents are native.
// Appium drives one context at a time, so tests switch explicitly.
import { config } from './config.ts';

export const NATIVE = 'NATIVE_APP';
const webviewName = () => `WEBVIEW_${config.appId}`;

/** Waits for the app's WebView to be debuggable and switches to it. */
export async function toWebview(timeout = 20_000): Promise<void> {
  let found: string | undefined;
  await driver.waitUntil(async () => {
    const contexts = (await driver.getContexts()) as unknown[];
    found = contexts.map(String).find((c) => c === webviewName());
    return Boolean(found);
  }, { timeout, interval: 250, timeoutMsg: `${webviewName()} context did not appear within ${timeout} ms` });
  await driver.switchContext(found!);
  // Right after an app restart, Appium may still be reconnecting to the new page: wait until
  // the page answers a script before the test's first command.
  await driver.waitUntil(async () => {
    try { return (await driver.execute(() => document.readyState)) === 'complete'; } catch { return false; }
  }, { timeout, interval: 250, timeoutMsg: `${webviewName()} did not answer within ${timeout} ms` });
}

export async function toNative(): Promise<void> {
  await driver.switchContext(NATIVE);
}

export async function currentContext(): Promise<string> {
  return String(await driver.getContext());
}

/** Android's system back (the back gesture or button), not the WebView's history back. */
export async function systemBack(): Promise<void> {
  await inNative(() => driver.pressKeyCode(4));
}

/** Closes the soft keyboard the way a user does, with a back press, if it is open. While it is
 *  open, Android gives the first back press to the keyboard, not to the app. */
/** Waits until the soft keyboard is open, or closed with `{ open: false }`. */
export async function waitForKeyboard({ open = true } = {}): Promise<void> {
  await inNative(() => driver.waitUntil(async () => (await driver.isKeyboardShown()) === open, {
    timeoutMsg: open ? 'The keyboard did not open' : 'The keyboard stayed open',
  }));
}

export async function closeKeyboard(): Promise<void> {
  await inNative(async () => {
    if (!(await driver.isKeyboardShown())) return;
    await driver.pressKeyCode(4);
    await driver.waitUntil(async () => !(await driver.isKeyboardShown()), { timeoutMsg: 'The keyboard stayed open' });
  });
}

/** Runs `action` in the native context and returns to the context it started in. */
export async function inNative<T>(action: () => Promise<T>): Promise<T> {
  const before = await currentContext();
  await toNative();
  try {
    return await action();
  } finally {
    if (before !== NATIVE) await driver.switchContext(before);
  }
}
