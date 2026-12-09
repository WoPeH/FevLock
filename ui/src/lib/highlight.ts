// Splits text into plain and matched parts for search highlighting (US-11 AC 4).
import type { Range16 } from './api';

export interface Part {
  text: string;
  match: boolean;
}

/**
 * `ranges` are UTF-16 offsets from the Rust core. They are sorted and clamped here,
 * and overlaps are merged, so bad input can never drop or repeat text.
 */
export function highlightParts(text: string, ranges: readonly Range16[] | undefined): Part[] {
  if (!ranges || ranges.length === 0 || text === '') return text === '' ? [] : [{ text, match: false }];
  const sorted = ranges
    .map((r) => ({ start: Math.max(0, Math.min(r.start, text.length)), end: Math.max(0, Math.min(r.end, text.length)) }))
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start);
  const parts: Part[] = [];
  let at = 0;
  for (const r of sorted) {
    const start = Math.max(r.start, at);
    if (r.end <= start) continue;
    if (start > at) parts.push({ text: text.slice(at, start), match: false });
    const last = parts[parts.length - 1];
    if (last?.match && start === at) last.text += text.slice(start, r.end);
    else parts.push({ text: text.slice(start, r.end), match: true });
    at = r.end;
  }
  if (at < text.length) parts.push({ text: text.slice(at), match: false });
  return parts;
}
