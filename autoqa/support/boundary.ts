// TD-03 security boundary: what the page holds, and what the Rust side sends it.
//
// Tauri delivers every command reply and event to the page through
// `__TAURI_INTERNALS__.runCallback`, which looks the callback up in the Map
// `__TAURI_INTERNALS__.callbacks` (Tauri 2.13, scripts/core.js). `invoke` itself is read-only,
// but wrapping that Map's `get` sees each delivery. A recording lasts until the page reloads.

type Callback = (data: unknown) => unknown;
type Recorder = { __fevlockReplies?: string[] };

/** Starts recording the Rust side's replies and events to the page, as JSON. */
export async function recordReplies(): Promise<void> {
  const error = await browser.execute(() => {
    const callbacks = (window as unknown as { __TAURI_INTERNALS__?: { callbacks?: Map<number, Callback> } })
      .__TAURI_INTERNALS__?.callbacks;
    if (!(callbacks instanceof Map)) return 'no __TAURI_INTERNALS__.callbacks Map (has Tauri changed?)';
    const replies: string[] = [];
    (window as unknown as Recorder).__fevlockReplies = replies;
    const get = Map.prototype.get;
    Object.defineProperty(callbacks, 'get', {
      value(this: Map<number, Callback>, id: number) {
        const callback = get.call(this, id) as Callback | undefined;
        return callback && ((data: unknown) => {
          replies.push(JSON.stringify(data) ?? 'undefined');
          return callback(data);
        });
      },
    });
    return '';
  });
  if (error) throw new Error(`AutoQA: cannot record replies: ${error}`);
}

/** The replies and events recorded since `recordReplies()`, as JSON. */
export async function recordedReplies(): Promise<string[]> {
  const replies = await browser.execute(() => (window as unknown as Recorder).__fevlockReplies);
  if (!replies) throw new Error('AutoQA: no recording (not started, or the page reloaded)');
  return replies;
}

/** The page's HTML and the values of its fields: a typed or filled-in value is not in the HTML. */
export async function pageText(): Promise<string> {
  return browser.execute(() => [
    document.documentElement.outerHTML,
    ...[...document.querySelectorAll('input, textarea')].map((field) => (field as HTMLInputElement).value),
  ].join('\n'));
}
