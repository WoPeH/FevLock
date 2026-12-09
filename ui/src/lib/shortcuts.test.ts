import { describe, expect, it, vi } from 'vitest';
import { handleKeydown, installShortcuts, isEditable } from './shortcuts';

const ctx = { vaultOpen: true, dev: false };

function key(init: KeyboardEventInit & { key: string }, target?: EventTarget) {
  const event = new KeyboardEvent('keydown', { cancelable: true, bubbles: true, ...init });
  if (target) Object.defineProperty(event, 'target', { value: target });
  return event;
}

describe('handleKeydown', () => {
  it('locks with Ctrl+L and Cmd+L (US-03 AC 1)', () => {
    for (const init of [{ ctrlKey: true }, { metaKey: true }]) {
      const lock = vi.fn();
      const event = key({ key: 'l', ...init });
      expect(handleKeydown(event, { lock }, ctx)).toBe(true);
      expect(lock).toHaveBeenCalledOnce();
      expect(event.defaultPrevented).toBe(true);
    }
  });

  it('accepts upper-case L (Caps Lock or Shift)', () => {
    const lock = vi.fn();
    handleKeydown(key({ key: 'L', ctrlKey: true }), { lock }, ctx);
    expect(lock).toHaveBeenCalledOnce();
  });

  it('does not lock when no vault is open, but still blocks the key', () => {
    const lock = vi.fn();
    const event = key({ key: 'l', ctrlKey: true });
    handleKeydown(event, { lock }, { ...ctx, vaultOpen: false });
    expect(lock).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
  });

  it.each([
    ['F5', {}],
    ['r', { ctrlKey: true }],
    ['R', { ctrlKey: true, shiftKey: true }],
    ['p', { ctrlKey: true }],
    ['f', { ctrlKey: true }],
    ['n', { ctrlKey: true }],
    ['+', { ctrlKey: true }],
    ['-', { ctrlKey: true }],
    ['0', { ctrlKey: true }],
    ['F3', {}],
    ['F7', {}],
    ['F12', {}],
    ['I', { ctrlKey: true, shiftKey: true }],
    ['ArrowLeft', { altKey: true }],
  ])('blocks the webview default for %s', (k, init) => {
    const event = key({ key: k, ...init });
    expect(handleKeydown(event, { lock: vi.fn() }, ctx)).toBe(true);
    expect(event.defaultPrevented).toBe(true);
  });

  it('keeps devtools keys in development builds', () => {
    const event = key({ key: 'F12' });
    expect(handleKeydown(event, { lock: vi.fn() }, { ...ctx, dev: true })).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  });

  it.each(['c', 'v', 'x', 'a', 'z'])('leaves Ctrl+%s alone inside a text field', (k) => {
    const input = document.createElement('input');
    const event = key({ key: k, ctrlKey: true }, input);
    expect(handleKeydown(event, { lock: vi.fn() }, ctx)).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  });

  it('leaves plain typing and Alt+Arrow inside a text field alone', () => {
    const input = document.createElement('input');
    for (const init of [{ key: 'a' }, { key: 'ArrowLeft', altKey: true }]) {
      const event = key(init, input);
      handleKeydown(event, { lock: vi.fn() }, ctx);
      expect(event.defaultPrevented).toBe(false);
    }
  });
});

describe('isEditable', () => {
  it('knows text fields from buttons', () => {
    const text = document.createElement('input');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    expect(isEditable(text)).toBe(true);
    expect(isEditable(document.createElement('textarea'))).toBe(true);
    expect(isEditable(checkbox)).toBe(false);
    expect(isEditable(document.createElement('button'))).toBe(false);
    expect(isEditable(null)).toBe(false);
  });
});

describe('installShortcuts', () => {
  it('blocks the context menu and Ctrl+wheel zoom, and uninstalls cleanly', () => {
    const lock = vi.fn();
    const remove = installShortcuts(window, { lock }, () => ctx);

    const menu = new MouseEvent('contextmenu', { cancelable: true });
    window.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);

    const zoom = new WheelEvent('wheel', { cancelable: true, ctrlKey: true });
    window.dispatchEvent(zoom);
    expect(zoom.defaultPrevented).toBe(true);

    const scroll = new WheelEvent('wheel', { cancelable: true });
    window.dispatchEvent(scroll);
    expect(scroll.defaultPrevented).toBe(false);

    window.dispatchEvent(key({ key: 'l', ctrlKey: true }));
    expect(lock).toHaveBeenCalledOnce();

    remove();
    window.dispatchEvent(key({ key: 'l', ctrlKey: true }));
    expect(lock).toHaveBeenCalledOnce();
  });
});
