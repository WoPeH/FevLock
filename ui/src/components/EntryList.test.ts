import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import EntryList from './EntryList.svelte';
import { summary } from '../test/ipc';
import type { EntrySummary } from '../lib/api';

function setup(entries: EntrySummary[], selectedId: string | null = null) {
  const props = {
    entries,
    selectedId,
    onselect: vi.fn(),
    onopen: vi.fn(),
    oncopyusername: vi.fn(),
    oncopypassword: vi.fn(),
    oncontextmenu: vi.fn(),
    onfavorite: vi.fn(),
  };
  const result = render(EntryList, { props });
  return { props, result, user: userEvent.setup() };
}

const rows = () => screen.queryAllByTestId('entry-row');

describe('EntryList (US-04)', () => {
  it('shows title, username, domain, heart and modified time (AC 2)', () => {
    setup([summary(1, { title: 'GitHub', favorite: true }), summary(2, { username: '' })]);
    const [first, second] = rows();
    expect(within(first).getByTestId('entry-title')).toHaveTextContent('GitHub');
    expect(within(first).getByTestId('entry-username')).toHaveTextContent('user1@mail.com');
    expect(within(first).getByTestId('entry-domain')).toHaveTextContent('example.com');
    expect(within(first).getByTestId('entry-favorite')).toHaveAttribute('data-favorite', 'true');
    expect(within(first).getByTestId('entry-modified')).toHaveTextContent('3d ago');
    expect(first).toHaveAttribute('data-entry-id', 'e0001');
    expect(within(second).queryByTestId('entry-username')).not.toBeInTheDocument();
  });

  it('renders only the rows in view for 1,000 entries (AC 7)', () => {
    setup(Array.from({ length: 1000 }, (_, i) => summary(i)));
    expect(rows().length).toBeGreaterThan(10);
    expect(rows().length).toBeLessThan(40);
    expect(rows()[0]).toHaveAttribute('data-entry-id', 'e0000');
  });

  it('marks the selected row', () => {
    setup([summary(1), summary(2)], 'e0002');
    expect(rows()[1]).toHaveAttribute('aria-selected', 'true');
    expect(rows()[0]).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByTestId('entry-list')).toHaveAttribute('aria-activedescendant', 'entry-e0002');
  });

  it('selects and opens on click (AC 4) and focuses the list', async () => {
    const { props, user } = setup([summary(1), summary(2)]);
    await user.click(rows()[1]);
    expect(props.onselect).toHaveBeenCalledWith('e0002');
    expect(props.onopen).toHaveBeenCalledWith('e0002');
    expect(screen.getByTestId('entry-list')).toHaveFocus();
  });

  it('moves with ↑/↓ and opens with Enter (AC 5)', async () => {
    const { props, result, user } = setup([summary(1), summary(2), summary(3)]);
    screen.getByTestId('entry-list').focus();
    await user.keyboard('{ArrowDown}');
    expect(props.onselect).toHaveBeenLastCalledWith('e0001');
    await result.rerender({ selectedId: 'e0001' });
    await user.keyboard('{ArrowDown}{End}');
    expect(props.onselect.mock.calls.map((c) => c[0])).toEqual(['e0001', 'e0002', 'e0003']);
    await result.rerender({ selectedId: 'e0003' });
    await user.keyboard('{ArrowDown}');
    expect(props.onselect).toHaveBeenLastCalledWith('e0003');
    await user.keyboard('{Enter}');
    expect(props.onopen).toHaveBeenCalledWith('e0003');
  });

  it('copies with Ctrl+B / Ctrl+C while the list has focus (US-09 AC 2)', async () => {
    const { props, user } = setup([summary(1)], 'e0001');
    screen.getByTestId('entry-list').focus();
    await user.keyboard('{Control>}b{/Control}');
    await user.keyboard('{Control>}c{/Control}');
    expect(props.oncopyusername).toHaveBeenCalledWith('e0001');
    expect(props.oncopypassword).toHaveBeenCalledWith('e0001');
  });

  it('leaves Ctrl+C as a normal copy when text is selected', async () => {
    const { props, user } = setup([summary(1)], 'e0001');
    const list = screen.getByTestId('entry-list');
    list.focus();
    window.getSelection()?.selectAllChildren(within(rows()[0]).getByTestId('entry-title'));
    await user.keyboard('{Control>}c{/Control}');
    expect(props.oncopypassword).not.toHaveBeenCalled();
    window.getSelection()?.removeAllRanges();
  });

  it('opens the context menu on right-click (US-08 AC 1)', async () => {
    const { props, user } = setup([summary(1)]);
    await user.pointer({ keys: '[MouseRight]', target: rows()[0] });
    expect(props.onselect).toHaveBeenCalledWith('e0001');
    expect(props.oncontextmenu).toHaveBeenCalledWith('e0001', expect.any(Number), expect.any(Number));
  });

  describe('motion (US-15)', () => {
    const many = Array.from({ length: 1000 }, (_, i) => summary(i));

    /** Calls of `element.animate`, as `[entry id, first keyframe transform]`. */
    function watchAnimations() {
      const spy = vi.spyOn(Element.prototype, 'animate');
      return () =>
        spy.mock.contexts.map((el, i) => [
          (el as HTMLElement).dataset.entryId,
          (spy.mock.calls[i][0] as Keyframe[])[0].transform,
        ]);
    }

    it('does not animate rows while scrolling', async () => {
      setup(many);
      const animations = watchAnimations();
      const list = screen.getByTestId('entry-list');
      Object.defineProperty(list, 'scrollTop', { value: 52 * 100, configurable: true });
      await fireEvent.scroll(list);
      expect(rows().some((r) => r.dataset.entryId === 'e0100')).toBe(true);
      expect(rows().some((r) => r.dataset.entryId === 'e0000')).toBe(false);
      expect(animations()).toEqual([]);
    });

    it('slides the rows below a deleted entry up by one row', async () => {
      const entries = many.slice(0, 5);
      const { result } = setup(entries);
      const animations = watchAnimations();
      await result.rerender({ entries: entries.filter((e) => e.id !== 'e0002') });
      expect(animations()).toEqual([
        // A copy of the deleted row fades away while the rows below close the gap.
        [undefined, undefined],
        ['e0003', 'translateY(52px)'],
        ['e0004', 'translateY(52px)'],
      ]);
      expect(rows().map((r) => r.dataset.entryId)).toEqual(['e0000', 'e0001', 'e0003', 'e0004']);
    });

    it('the leaving copy collapses in step with the rows sliding up, so they never overlap', async () => {
      const entries = many.slice(0, 3);
      const { result } = setup(entries);
      const spy = vi.spyOn(Element.prototype, 'animate');
      await result.rerender({ entries: [entries[0], entries[2]] });
      const [ghost, slide] = spy.mock.calls;
      expect(ghost[0]).toEqual([
        { opacity: 1, clipPath: 'inset(0 0 0 0)' },
        { opacity: 0, clipPath: 'inset(0 0 100% 0)' },
      ]);
      const { duration, easing } = slide[1] as KeyframeAnimationOptions;
      expect(ghost[1]).toMatchObject({ duration, easing });
    });

    it('moves a renamed entry to its new place', async () => {
      const entries = many.slice(0, 4);
      const { result } = setup(entries);
      const animations = watchAnimations();
      const renamed = [entries[1], entries[2], entries[3], { ...entries[0], title: 'Zzz' }];
      await result.rerender({ entries: renamed });
      expect(animations()).toEqual([
        ['e0001', 'translateY(52px)'],
        ['e0002', 'translateY(52px)'],
        ['e0003', 'translateY(52px)'],
        ['e0000', 'translateY(-156px)'],
      ]);
    });

    it('does not animate a switch to another view', async () => {
      const { result } = setup(many.slice(0, 10));
      const animations = watchAnimations();
      await result.rerender({ entries: many.slice(3, 6) });
      expect(animations()).toEqual([]);
    });

    it('on a new search, slides staying rows, fades new ones in and dropped ones out', async () => {
      const { result } = setup(many.slice(0, 4));
      const animations = watchAnimations();
      // e0000 and e0002 drop out, e0003 moves up by two rows, e0009 is new.
      await result.rerender({ entries: [many[1], many[3], many[9]], filterKey: 'q' });
      expect(animations()).toEqual([
        ['e0001', 'translateY(52px)'],
        ['e0003', 'translateY(104px)'],
        ['e0009', undefined],
        [undefined, undefined],
        [undefined, undefined],
      ]);
      // The fading copies are not rows: tests and screen readers only see the results.
      expect(rows().map((r) => r.dataset.entryId)).toEqual(['e0001', 'e0003', 'e0009']);
    });

    it('fading copies are removed when their animation ends', async () => {
      const { result } = setup(many.slice(0, 3));
      await result.rerender({ entries: [many[0]], filterKey: 'q' });
      await Promise.resolve();
      expect(document.querySelectorAll('.ghost')).toHaveLength(0);
    });
  });
});

describe('EntryList selection highlight (US-15 "List row")', () => {
  const many = Array.from({ length: 1000 }, (_, i) => summary(i));
  const highlight = () => screen.queryByTestId('selection-highlight');

  it('sits behind the selected row and appears without gliding', () => {
    setup(many.slice(0, 5), 'e0002');
    expect(highlight()).toHaveStyle({ transform: 'translateY(104px)' });
    expect(highlight()).toHaveAttribute('data-glide', 'false');
  });

  it('is absent without a selection', () => {
    setup(many.slice(0, 5));
    expect(highlight()).not.toBeInTheDocument();
  });

  it('glides to a nearby row (click, arrow keys)', async () => {
    const { result } = setup(many.slice(0, 5), 'e0002');
    await result.rerender({ selectedId: 'e0003' });
    expect(highlight()).toHaveStyle({ transform: 'translateY(156px)' });
    expect(highlight()).toHaveAttribute('data-glide', 'true');
  });

  it('jumps, without gliding, to a row more than a screen away (Home/End)', async () => {
    const { result } = setup(many, 'e0001');
    await result.rerender({ selectedId: 'e0900' });
    expect(highlight()).toHaveStyle({ transform: `translateY(${900 * 52}px)` });
    expect(highlight()).toHaveAttribute('data-glide', 'false');
  });

  it('stays the same element in the same place while scrolling (no flicker)', async () => {
    setup(many, 'e0003');
    const before = highlight();
    const list = screen.getByTestId('entry-list');
    Object.defineProperty(list, 'scrollTop', { value: 52 * 100, configurable: true });
    await fireEvent.scroll(list);
    expect(highlight()).toBe(before);
    expect(highlight()).toHaveStyle({ transform: 'translateY(156px)' });
  });

  it('moves with its row when a row above is deleted', async () => {
    const entries = many.slice(0, 5);
    const { result } = setup(entries, 'e0003');
    await result.rerender({ entries: entries.filter((e) => e.id !== 'e0001') });
    expect(highlight()).toHaveStyle({ transform: 'translateY(104px)' });
    expect(highlight()).toHaveAttribute('data-glide', 'true');
  });

  it('does not glide into a new search or another view', async () => {
    const { result } = setup(many.slice(0, 10), 'e0004');
    await result.rerender({ entries: [many[2], many[4]], filterKey: 'q' });
    expect(highlight()).toHaveStyle({ transform: 'translateY(52px)' });
    expect(highlight()).toHaveAttribute('data-glide', 'false');
  });
});

describe('EntryList favorites (US-13)', () => {
  it('the heart sets favorite without selecting or opening the row (AC 1, AC 2)', async () => {
    const { props, user } = setup([summary(1), summary(2, { favorite: true })]);
    const [first, second] = rows();
    const animate = vi.spyOn(Element.prototype, 'animate');
    const heart = within(first).getByTestId('entry-favorite');
    expect(heart).toHaveAccessibleName('Add to favorites');
    await user.click(heart);
    expect(props.onfavorite).toHaveBeenCalledWith('e0001', true);
    expect(animate.mock.contexts[0]).toBe(heart.querySelector('svg'));
    await user.click(within(second).getByTestId('entry-favorite'));
    expect(props.onfavorite).toHaveBeenLastCalledWith('e0002', false);
    expect(animate).toHaveBeenCalledTimes(1);
    expect(props.onselect).not.toHaveBeenCalled();
    expect(props.onopen).not.toHaveBeenCalled();
  });

  it('a mouse press on the heart keeps focus where it is; a finger press does not (D-01)', async () => {
    setup([summary(1)]);
    const heart = within(rows()[0]).getByTestId('entry-favorite');
    // fireEvent returns false when the handler cancelled the event's default (moving focus).
    expect(await fireEvent.pointerDown(heart, { pointerType: 'mouse', isPrimary: true })).toBe(false);
    expect(await fireEvent.pointerDown(heart, { pointerType: 'touch', isPrimary: true })).toBe(true);
  });
});

describe('EntryList dragging onto a group (US-12 AC 9)', () => {
  /** A stand-in for a sidebar group under the pointer (jsdom has no layout). */
  function dropTarget(groupId: string) {
    const target = document.createElement('button');
    target.dataset.dropGroup = groupId;
    document.body.append(target);
    Object.defineProperty(document, 'elementFromPoint', { value: () => target, configurable: true });
    return target;
  }

  afterEach(() => {
    Reflect.deleteProperty(document, 'elementFromPoint');
    document.querySelectorAll('[data-drop-group]').forEach((n) => n.remove());
  });

  function setupDraggable() {
    const onmove = vi.fn();
    const { props, result } = setup([summary(1), summary(2)]);
    void result.rerender({ onmove });
    return { props, onmove };
  }

  async function drag(from: HTMLElement, path: [number, number][]) {
    await fireEvent.mouseDown(from, { button: 0, clientX: 10, clientY: 10 });
    for (const [x, y] of path) await fireEvent.mouseMove(window, { clientX: x, clientY: y });
  }

  it('a small move is still a click; past 5 px it drags and the row dims', async () => {
    const { onmove } = setupDraggable();
    dropTarget('g2');
    const [first] = rows();
    await drag(first, [[12, 12]]);
    expect(first).not.toHaveClass('dragged');
    await fireEvent.mouseMove(window, { clientX: 40, clientY: 80 });
    expect(first).toHaveClass('dragged');
    await fireEvent.mouseUp(window, { clientX: 40, clientY: 80 });
    expect(onmove).toHaveBeenCalledWith('e0001', 'g2');
    expect(first).not.toHaveClass('dragged');
  });

  it('a drop on its own group or on nothing does not move', async () => {
    const { onmove } = setupDraggable();
    dropTarget('g1');
    await drag(rows()[0], [[40, 80]]);
    await fireEvent.mouseUp(window, { clientX: 40, clientY: 80 });
    Reflect.deleteProperty(document, 'elementFromPoint');
    await drag(rows()[0], [[40, 80]]);
    await fireEvent.mouseUp(window, { clientX: 40, clientY: 80 });
    expect(onmove).not.toHaveBeenCalled();
  });

  it('Esc cancels the drag and nothing else', async () => {
    const { onmove } = setupDraggable();
    dropTarget('g2');
    const windowEsc = vi.fn();
    window.addEventListener('keydown', windowEsc);
    await drag(rows()[0], [[40, 80]]);
    await fireEvent.keyDown(window, { key: 'Escape' });
    window.removeEventListener('keydown', windowEsc);
    expect(rows()[0]).not.toHaveClass('dragged');
    await fireEvent.mouseUp(window, { clientX: 40, clientY: 80 });
    expect(onmove).not.toHaveBeenCalled();
    expect(windowEsc).not.toHaveBeenCalled();
  });

  it('a drag that ends on its own row does not also open it', async () => {
    const { props } = setupDraggable();
    const [first] = rows();
    await drag(first, [[40, 80]]);
    await fireEvent.mouseUp(first, { clientX: 40, clientY: 80 });
    await fireEvent.click(first);
    expect(props.onopen).not.toHaveBeenCalled();
    // The next real click works again.
    await new Promise((r) => setTimeout(r, 0));
    await fireEvent.click(first);
    expect(props.onopen).toHaveBeenCalledWith('e0001');
  });

  it('pressing the heart never starts a drag', async () => {
    const { onmove } = setupDraggable();
    dropTarget('g2');
    await drag(within(rows()[0]).getByTestId('entry-favorite'), [[40, 80]]);
    expect(rows()[0]).not.toHaveClass('dragged');
    await fireEvent.mouseUp(window, { clientX: 40, clientY: 80 });
    expect(onmove).not.toHaveBeenCalled();
  });
});

describe('EntryList search results (US-11)', () => {
  it('highlights matches in titles and usernames (AC 4)', () => {
    setup([
      {
        ...summary(1, { title: 'My GitHub', username: 'git@mail.com' }),
        titleRanges: [{ start: 3, end: 6 }],
        usernameRanges: [{ start: 0, end: 3 }],
      } as EntrySummary,
    ]);
    const [first] = rows();
    const title = within(first).getByTestId('entry-title');
    expect(title).toHaveTextContent('My GitHub');
    expect([...title.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['Git']);
    const username = within(first).getByTestId('entry-username');
    expect([...username.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['git']);
  });

  it('focusFirst selects the first row and focuses the list (AC 9)', () => {
    const { props, result } = setup([summary(1), summary(2)]);
    (result.component as unknown as { focusFirst(): void }).focusFirst();
    expect(props.onselect).toHaveBeenCalledWith('e0001');
    expect(screen.getByTestId('entry-list')).toHaveFocus();
  });
});
