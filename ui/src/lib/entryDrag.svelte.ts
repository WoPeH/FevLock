// Dragging an entry row onto a group in the sidebar (US-12 AC 9, desktop).
//
// Plain mouse events, not HTML drag and drop: the list is windowed, so the row that
// started a drag may leave the DOM while it is dragged, and a small label with the
// title reads better than a picture of the whole row. The row (EntryList) starts a
// drag, groups (GroupList) are found under the pointer by `data-drop-group`, and
// MainShell draws the label and does the move.

export interface DraggedEntry {
  id: string;
  title: string;
  groupId: string;
}

/** The mouse must move this far (px) before a press becomes a drag; clicks stay clicks. */
export const DRAG_THRESHOLD = 5;

/** The group under the point that the entry could move to, if any. */
function dropTargetAt(x: number, y: number, from: string): string | null {
  const element = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(x, y) : null;
  const id = element?.closest<HTMLElement>('[data-drop-group]')?.dataset.dropGroup ?? null;
  return id && id !== from ? id : null;
}

class EntryDrag {
  /** The entry being dragged, once the mouse moved past the threshold. */
  entry = $state<DraggedEntry | null>(null);
  x = $state(0);
  y = $state(0);
  /** The group the entry would move to if dropped now (it is highlighted). */
  over = $state<string | null>(null);

  /**
   * Called on mousedown on a row. Nothing happens until the mouse moves past the
   * threshold; a drop on a group calls `ondrop`. Esc or leaving the window cancels.
   */
  press(event: MouseEvent, entry: DraggedEntry, ondrop: (id: string, groupId: string) => void) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || this.entry) return;
    const startX = event.clientX;
    const startY = event.clientY;
    let started = false;
    let cancelled = false;

    const onMove = (e: MouseEvent) => {
      if (cancelled) return;
      if (!started) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < DRAG_THRESHOLD) return;
        started = true;
        this.entry = entry;
        document.documentElement.classList.add('dragging-entry');
      }
      e.preventDefault();
      this.x = e.clientX;
      this.y = e.clientY;
      this.over = dropTargetAt(e.clientX, e.clientY, entry.groupId);
    };

    const onUp = (e: MouseEvent) => {
      const target = started && !cancelled ? dropTargetAt(e.clientX, e.clientY, entry.groupId) : null;
      stop();
      if (started) suppressNextClick();
      if (target) ondrop(entry.id, target);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !started || cancelled) return;
      // Only the drag; the window's Esc (close the panel) must not run too.
      e.preventDefault();
      e.stopPropagation();
      cancelled = true;
      this.clear();
    };

    const stop = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', stop);
      this.clear();
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', stop);
  }

  private clear() {
    this.entry = null;
    this.over = null;
    document.documentElement.classList.remove('dragging-entry');
  }
}

/** A drag that ends over its own row must not also select and open that row. */
function suppressNextClick() {
  const swallow = (e: MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
  };
  window.addEventListener('click', swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
}

export const entryDrag = new EntryDrag();
