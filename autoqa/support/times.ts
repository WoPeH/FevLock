// Times as the app shows them, computed on the device (its clock, time zone and date format)
// from the documented rules (docs/ui-test-hooks.md, US-04 AC 2, US-06 AC 2).

/** The row's time: "just now", "5m ago", "3h ago", "3d ago", "2w ago", then a date ("8 Dec",
 *  or "8 Dec 2024" in another year). */
export function relativeTimes(isos: string[]): Promise<string[]> {
  return browser.execute((list: string[]) => list.map((iso) => {
    const time = Date.parse(iso), ago = Math.max(0, Date.now() - time);
    const m = 60_000, h = 60 * m, d = 24 * h, w = 7 * d;
    if (ago < m) return 'just now';
    if (ago < h) return `${Math.floor(ago / m)}m ago`;
    if (ago < d) return `${Math.floor(ago / h)}h ago`;
    if (ago < w) return `${Math.floor(ago / d)}d ago`;
    if (ago < 5 * w) return `${Math.floor(ago / w)}w ago`;
    const date = new Date(time);
    const sameYear = date.getFullYear() === new Date().getFullYear();
    return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
  }), isos);
}

/** The details' created and modified times: "8 Dec 2026, 14:32". */
export function fullTime(iso: string): Promise<string> {
  return browser.execute((value: string) => new Date(Date.parse(value)).toLocaleString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }), iso);
}

/** The recovery question's time for a copy saved today (US-02 AC 11), as a RegExp source:
 *  today's day and short month in the phone's format ("15 Dec" or "Dec 15"), then hh:mm. */
export async function savedTodayPattern(): Promise<string> {
  const day = await browser.execute(() => new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(new Date()));
  return `${day.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}, \\d{2}:\\d{2}`;
}
