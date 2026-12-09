// Times shown in the list and the details panel (US-04 AC 2, US-06 AC 2).

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

/** "just now", "5m ago", "3h ago", "3d ago", "2w ago", then a date ("8 Dec", or "8 Dec 2024"). */
export function relativeTime(iso: string, now: number = Date.now(), locale = 'en-GB'): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return '';
  const ago = Math.max(0, now - time);
  if (ago < MINUTE) return 'just now';
  if (ago < HOUR) return `${Math.floor(ago / MINUTE)}m ago`;
  if (ago < DAY) return `${Math.floor(ago / HOUR)}h ago`;
  if (ago < WEEK) return `${Math.floor(ago / DAY)}d ago`;
  if (ago < 5 * WEEK) return `${Math.floor(ago / WEEK)}w ago`;
  const date = new Date(time);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

/** "8 Dec 2026, 14:32" for created / modified in the details panel. */
export function fullTime(iso: string, locale = 'en-GB'): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return '';
  return new Date(time).toLocaleString(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}
