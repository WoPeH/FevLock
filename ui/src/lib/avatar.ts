// Letter avatars (US-04 AC 2): the first letter of the title on a muted colour that
// depends only on the title, so an entry always looks the same.

export const AVATAR_COLOURS = 8;

/** The first character as the user sees it (also for emoji and combined letters). */
export function avatarLetter(title: string): string {
  const trimmed = title.trim();
  if (!trimmed) return '?';
  const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null;
  const first = segmenter
    ? (segmenter.segment(trimmed)[Symbol.iterator]().next().value?.segment ?? '?')
    : ([...trimmed][0] ?? '?');
  return first.toLocaleUpperCase();
}

/** 1 to 8, picked with FNV-1a over the lower-cased title. */
export function avatarIndex(title: string): number {
  let hash = 0x811c9dc5;
  for (const ch of title.trim().toLocaleLowerCase()) {
    hash ^= ch.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return (hash % AVATAR_COLOURS) + 1;
}

export function avatarColour(title: string): string {
  return `var(--avatar-${avatarIndex(title)})`;
}
