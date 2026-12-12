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
}

export async function toNative(): Promise<void> {
  await driver.switchContext(NATIVE);
}

export async function currentContext(): Promise<string> {
  return String(await driver.getContext());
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
