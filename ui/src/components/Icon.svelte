<script lang="ts" module>
  // One outlined, single-colour icon set (US-14). 24×24 paths, stroked with currentColor.
  const PATHS = {
    copy: 'M9 9h10v11H9z M5 15V4h10',
    check: 'M5 12.5l4.5 4.5L19 7.5',
    eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
    'eye-off':
      'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z M4 4l16 16',
    edit: 'M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4',
    trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v6 M14 11v6',
    close: 'M6 6l12 12 M18 6L6 18',
    heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z',
    link: 'M10 14l10-10 M14 4h6v6 M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
    refresh: 'M20 11a8 8 0 1 0-2.3 5.7 M20 5v6h-6',
    dice: 'M5 5h14v14H5z M9 9h.01 M15 9h.01 M12 12h.01 M9 15h.01 M15 15h.01',
    plus: 'M12 5v14 M5 12h14',
    lock: 'M5 11h14v9H5z M8 11V8a4 4 0 0 1 8 0v3',
    warning: 'M12 4L2.5 20h19z M12 10v4 M12 17h.01',
    user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z M4 20a8 8 0 0 1 16 0',
    key: 'M14 10a4 4 0 1 0-1.2 2.9L20 20 M17 17l2-2',
    search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z M20 20l-4-4',
    back: 'M19 12H5 M11 6l-6 6 6 6',
    list: 'M9 6h11 M9 12h11 M9 18h11 M4.5 6h.01 M4.5 12h.01 M4.5 18h.01',
    folder: 'M3 7a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z',
    more: 'M12 5h.01 M12 12h.01 M12 19h.01',
    phone: 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z M11 18h2',
  } as const;

  export type IconName = keyof typeof PATHS;
</script>

<script lang="ts">
  interface Props {
    name: IconName;
    size?: number;
    filled?: boolean;
  }

  let { name, size = 16, filled = false }: Props = $props();
</script>

<svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" class="icon">
  <path
    d={PATHS[name]}
    fill={filled ? 'currentColor' : 'none'}
    stroke="currentColor"
    stroke-width="1.7"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
</svg>

<style>
  .icon {
    flex: none;
  }
</style>
