// Toasts (US-08 "Undo", US-09 "Password copied"). One shared list; the newest is last.

export type ToastKind = 'undo' | 'copy' | 'info' | 'error';

export interface ToastAction {
  label: string;
  testid: string;
  run: () => void;
}

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
  /** How long it stays, in ms. Shown as a shrinking bar. */
  duration: number;
  action?: ToastAction;
}

class Toasts {
  items = $state<Toast[]>([]);
  #next = 1;
  #timers = new Map<number, ReturnType<typeof setTimeout>>();

  /**
   * Shows a toast. Only one toast per kind is visible: a new "Password copied" replaces
   * the old one, and a second delete replaces the first "Undo" (that deletion is final).
   */
  show(toast: Omit<Toast, 'id'>): number {
    this.dismissKind(toast.kind);
    const id = this.#next++;
    this.items.push({ ...toast, id });
    this.#timers.set(
      id,
      setTimeout(() => this.dismiss(id), toast.duration),
    );
    return id;
  }

  dismiss(id: number) {
    clearTimeout(this.#timers.get(id));
    this.#timers.delete(id);
    this.items = this.items.filter((t) => t.id !== id);
  }

  dismissKind(kind: ToastKind) {
    for (const t of this.items.filter((t) => t.kind === kind)) this.dismiss(t.id);
  }

  clear() {
    for (const t of [...this.items]) this.dismiss(t.id);
  }
}

export const toasts = new Toasts();

/** How long "Undo" stays (US-08 AC 2). */
export const UNDO_MS = 5_000;
/** The clipboard is cleared after this long, in Rust (US-09 AC 3). */
export const CLIPBOARD_MS = 30_000;
