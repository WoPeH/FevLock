// Layout checks in the page (US-16 AC 7, US-13 AC 6). CSS pixels in the WebView are dp.

/** Controls a finger can use: buttons, links, fields, list rows and options, and labels that
 *  wrap a checkbox or radio (the label is what a finger taps). */
const CONTROLS = [
  'button', 'a[href]', 'input:not([type=hidden])', 'select', 'textarea', 'label:has(input[type=checkbox], input[type=radio])',
  ...['button', 'link', 'menuitem', 'tab', 'option', 'switch', 'checkbox', 'radio', 'slider'].map((r) => `[role=${r}]`),
].join(', ');

/** `stops`: for an area under 48 dp, where it is and what ends it on each side, for the report. */
export type TouchTarget = { name: string; width: number; height: number; stops?: string };

/** Each control on screen with the width and height of its touch area in dp, measured through
 *  its centre. The touch area is where a tap lands on the control (`elementFromPoint`), so an
 *  area enlarged with a pseudo-element counts, and a neighbour that takes part of it does not.
 *  The left and right screen edges count as part of the area (a finger there still lands);
 *  the WebView's top and bottom border the system bars, so they don't.
 *  Skipped: controls that are only partly on screen (scrolled out or covered), controls whose
 *  48 dp square is partly scrolled out of a scrolling area (a list row half under the list's top
 *  edge), and controls whose 48 dp square reaches under something that floats over the content
 *  for a while: the + button over the list, or a toast. */
export async function touchTargets(): Promise<TouchTarget[]> {
  await layoutStill();
  return browser.execute((selector: string) => {
    const STEP = 0.25;
    const MAX = 30;
    const vw = innerWidth;
    const vh = innerHeight;
    const within = (el: Element, x: number, y: number) => {
      if (y < 0 || y >= vh) return false;
      if (x < 0 || x >= vw) return true;
      const hit = document.elementFromPoint(x, y);
      return !!hit && (hit === el || el.contains(hit));
    };
    const reach = (el: Element, cx: number, cy: number, dx: number, dy: number) => {
      let d = 0;
      while (d < MAX && within(el, cx + dx * (d + STEP), cy + dy * (d + STEP))) d += STEP;
      return d;
    };
    /** What a tap just past the area's edge lands on. */
    const stop = (el: Element, cx: number, cy: number, dx: number, dy: number) => {
      const d = reach(el, cx, cy, dx, dy) + STEP;
      const [x, y] = [cx + dx * d, cy + dy * d];
      if (y < 0 || y >= vh) return 'screen edge';
      const hit = document.elementFromPoint(x, y) as HTMLElement | null;
      if (!hit) return 'nothing';
      const testid = hit.closest('[data-testid]')?.getAttribute('data-testid');
      return `${hit.tagName.toLowerCase()}${hit.className && typeof hit.className === 'string' ? `.${hit.className.split(' ')[0]}` : ''}${testid ? ` in "${testid}"` : ''}`;
    };
    const controls = [...document.querySelectorAll(selector)];
    const floating = [
      ...controls.filter((el) => ['absolute', 'fixed'].includes(getComputedStyle(el).position)),
      ...document.querySelectorAll('[data-testid="toast"]'),
    ];
    /** The top and bottom of what the element's scrolling areas show (the screen at most). */
    const scrollport = (el: Element) => {
      let [top, bottom] = [0, vh];
      for (let a = el.parentElement; a; a = a.parentElement) {
        if (!['auto', 'scroll'].includes(getComputedStyle(a).overflowY)) continue;
        const r = a.getBoundingClientRect();
        [top, bottom] = [Math.max(top, r.top), Math.min(bottom, r.bottom)];
      }
      return { top, bottom };
    };
    const overlaps = (a: DOMRect, b: { left: number; top: number; right: number; bottom: number }) =>
      a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const out: { name: string; width: number; height: number; stops?: string }[] = [];
    for (const el of controls) {
      if (el.closest('[inert], [aria-hidden="true"]')) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      // The middle of each edge, not the corners: hit-testing follows rounded corners.
      const edges = [[cx, r.top + 1], [cx, r.bottom - 1], [r.left + 1, cy], [r.right - 1, cy]];
      if (r.left < 0 || r.right > vw || ![[cx, cy], ...edges].every(([x, y]) => within(el, x, y))) continue;
      const square = { left: cx - 24, top: cy - 24, right: cx + 24, bottom: cy + 24 };
      const port = scrollport(el);
      if (square.top < port.top || square.bottom > port.bottom) continue;
      if (floating.some((f) => f !== el && !f.contains(el) && !el.contains(f) && overlaps(f.getBoundingClientRect(), square))) continue;
      const html = el as HTMLElement;
      const label = html.dataset.testid ?? el.getAttribute('aria-label') ?? html.innerText?.trim().split('\n')[0].slice(0, 30) ?? '';
      // On each side the area can reach up to one step past the last point that hit it.
      const width = reach(el, cx, cy, -1, 0) + reach(el, cx, cy, 1, 0) + STEP * 2;
      const height = reach(el, cx, cy, 0, -1) + reach(el, cx, cy, 0, 1) + STEP * 2;
      const target: { name: string; width: number; height: number; stops?: string } = { name: `${el.tagName.toLowerCase()} "${label}"`, width, height };
      if (width < 48 || height < 48) {
        const sides = ([['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]] as const)
          .map(([side, dx, dy]) => `${side}: ${reach(el, cx, cy, dx, dy)} to ${stop(el, cx, cy, dx, dy)}`);
        target.stops = `centre ${Math.round(cx)},${Math.round(cy)}; ${sides.join('; ')}`;
      }
      out.push(target);
    }
    return out;
  }, CONTROLS);
}

/** Elements that stick out of the screen at the sides (partly; one wholly off screen is a panel
 *  waiting to slide in), and the page itself if it scrolls sideways. Elements in a container
 *  that scrolls sideways are left out. */
export async function widerThanScreen(): Promise<string[]> {
  return browser.execute(() => {
    const vw = innerWidth;
    const out: string[] = [];
    if (document.documentElement.scrollWidth > vw) out.push(`the page (${document.documentElement.scrollWidth} dp wide)`);
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.right <= 0 || r.left >= vw) continue;
      if (r.left > -0.5 && r.right < vw + 0.5) continue;
      if (getComputedStyle(el).visibility === 'hidden' || el.closest('[inert], [aria-hidden="true"]')) continue;
      let scroller = el.parentElement;
      while (scroller && !['auto', 'scroll'].includes(getComputedStyle(scroller).overflowX)) scroller = scroller.parentElement;
      if (scroller) continue;
      const html = el as HTMLElement;
      out.push(`${el.tagName.toLowerCase()} "${html.dataset.testid ?? html.className}" ${Math.round(r.left)}–${Math.round(r.right)}`);
    }
    return out;
  });
}

/** Scrolls every scrolling area of the page to its end, so the controls at the bottom show. */
/** Waits (up to 3 s) until no control on the page moved between two frames: a screen, a
 *  sheet or a toast that is still sliding in is measured where it stops. */
async function layoutStill(): Promise<void> {
  await browser.waitUntil(() => browser.execute(async (selector: string) => {
    const boxes = () => [...document.querySelectorAll(selector)].map((el) => {
      const r = el.getBoundingClientRect();
      return `${r.x},${r.y},${r.width},${r.height}`;
    }).join(';');
    const before = boxes();
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    return boxes() === before;
  }, CONTROLS), { timeout: 3000, timeoutMsg: 'The layout kept moving' });
}

/** Scrolls every vertical scroller back to its start. */
export async function scrollToStart(): Promise<void> {
  await browser.execute(async () => {
    for (const el of document.querySelectorAll('*')) {
      if (el.scrollHeight > el.clientHeight + 1 && ['auto', 'scroll'].includes(getComputedStyle(el).overflowY)) el.scrollTop = 0;
    }
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
}

export async function scrollToEnd(): Promise<void> {
  await browser.execute(async () => {
    for (const el of document.querySelectorAll('*')) {
      if (el.scrollHeight > el.clientHeight + 1 && ['auto', 'scroll'].includes(getComputedStyle(el).overflowY)) el.scrollTop = el.scrollHeight;
    }
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
}
