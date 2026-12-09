// One global keyboard handler (TD-03 "Keyboard shortcuts").
// It runs FevLock's shortcuts and stops the webview's own defaults
// (find bar, print, reload, zoom, navigation, context menu).

export interface ShortcutActions {
  /** Ctrl/Cmd+L (US-03 AC 1). */
  lock(): void;
}

export interface ShortcutContext {
  vaultOpen: boolean;
  /** Keep the devtools keys working in development builds. */
  dev: boolean;
}

/** Ctrl/Cmd + key combinations that belong to the browser, not to FevLock. */
const BLOCKED_WITH_MOD = new Set(['r', 'p', 'f', 'g', 'h', 'j', 'u', 's', 'n', 'o', 'd', 't', 'w', '+', '=', '-', '0']);
const BLOCKED_KEYS = new Set(['F1', 'F3', 'F5', 'F7', 'BrowserBack', 'BrowserForward', 'BrowserRefresh', 'BrowserSearch']);

export function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) {
    return !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color', 'file'].includes(target.type);
  }
  return false;
}

/** Returns `true` when the event was handled or blocked. */
export function handleKeydown(event: KeyboardEvent, actions: ShortcutActions, context: ShortcutContext): boolean {
  const mod = event.ctrlKey || event.metaKey;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;

  if (mod && !event.altKey && key === 'l') {
    event.preventDefault();
    if (context.vaultOpen) actions.lock();
    return true;
  }

  if (context.dev && (key === 'F12' || (mod && event.shiftKey && key === 'i'))) {
    return false;
  }

  const blocked =
    BLOCKED_KEYS.has(key) ||
    key === 'F12' ||
    (mod && BLOCKED_WITH_MOD.has(key)) ||
    (mod && event.shiftKey && key === 'i') ||
    (event.altKey && (key === 'ArrowLeft' || key === 'ArrowRight') && !isEditable(event.target));

  if (blocked) {
    event.preventDefault();
    return true;
  }
  // Everything else, including Ctrl+C/V/X/A/Z in text fields, works as usual.
  return false;
}

/** Installs the handlers on `target` and returns a function that removes them. */
export function installShortcuts(
  target: Window,
  actions: ShortcutActions,
  getContext: () => ShortcutContext,
): () => void {
  const onKeydown = (e: KeyboardEvent) => {
    handleKeydown(e, actions, getContext());
  };
  const onContextMenu = (e: MouseEvent) => {
    if (!getContext().dev) e.preventDefault();
  };
  // Ctrl + mouse wheel would zoom the page.
  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey) e.preventDefault();
  };
  target.addEventListener('keydown', onKeydown);
  target.addEventListener('contextmenu', onContextMenu);
  target.addEventListener('wheel', onWheel, { passive: false });
  return () => {
    target.removeEventListener('keydown', onKeydown);
    target.removeEventListener('contextmenu', onContextMenu);
    target.removeEventListener('wheel', onWheel);
  };
}
