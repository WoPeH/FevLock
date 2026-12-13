// Toasts (US-08, US-09): one per kind at a time.
import { byTestId } from '../selectors.ts';

export type ToastKind = 'undo' | 'copy' | 'error' | 'info';

export const toast = {
  of: (kind: ToastKind) => $(`[data-testid="toast"][data-kind="${kind}"]`),
  message: (kind: ToastKind) => $(`[data-testid="toast"][data-kind="${kind}"] [data-testid="toast-message"]`),
  undo: () => byTestId('toast-undo'),
  bar: (kind: ToastKind) => $(`[data-testid="toast"][data-kind="${kind}"] [data-testid="toast-bar"]`),
  dismiss: (kind: ToastKind) => $(`[data-testid="toast"][data-kind="${kind}"] [data-testid="toast-dismiss"]`),

  /** Starts timing the next toast of this kind with the page's clock. Call it before the action
   *  that shows the toast; `age()` then excludes WebDriver round trips and context switches. */
  async watch(kind: ToastKind): Promise<void> {
    await browser.execute((k: string) => {
      const w = window as unknown as { toastShownAt?: number };
      delete w.toastShownAt;
      const observer = new MutationObserver(() => {
        if (document.querySelector(`[data-testid="toast"][data-kind="${k}"]`)) {
          w.toastShownAt = performance.now();
          observer.disconnect();
        }
      });
      observer.observe(document.body, { subtree: true, childList: true });
    }, kind);
  },

  /** Milliseconds since the watched toast appeared, by the page's clock. */
  async age(): Promise<number> {
    const age = await browser.execute(() => {
      const shown = (window as unknown as { toastShownAt?: number }).toastShownAt;
      return shown === undefined ? null : performance.now() - shown;
    });
    if (age === null) throw new Error('The watched toast has not appeared');
    return age;
  },

  /** Waits until the watched toast is `ms` old. */
  async waitUntilAge(ms: number): Promise<void> {
    const age = await this.age();
    if (age < ms) await browser.pause(ms - age);
  },
};
