// Transitions for US-15: 120–250 ms, ease-out to appear, ease-in to leave,
// transform and opacity only. With the OS "reduce motion" setting on, movement
// becomes a plain fade (US-15 AC 4).

import { fade, scale, type TransitionConfig } from 'svelte/transition';
import { cubicIn, cubicOut } from 'svelte/easing';

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** A centred card appearing (welcome, create, unlock). */
export function cardIn(node: Element): TransitionConfig {
  return prefersReducedMotion()
    ? fade(node, { duration: 150, easing: cubicOut })
    : scale(node, { start: 0.97, opacity: 0, duration: 220, easing: cubicOut });
}

/** The unlock card fading and scaling out (≤ 300 ms with the main view fading in). */
export function cardOut(node: Element): TransitionConfig {
  return prefersReducedMotion()
    ? fade(node, { duration: 120, easing: cubicIn })
    : scale(node, { start: 0.96, opacity: 0, duration: 180, easing: cubicIn });
}

/**
 * The heart "pops" when favorite is turned on (US-13 AC 2): it scales up and back.
 * Only the icon moves, not the button's hover background. Nothing with reduce motion.
 */
export function popHeart(button: Element): void {
  if (prefersReducedMotion()) return;
  const icon = button.querySelector('svg') ?? button;
  icon.animate(
    [{ transform: 'scale(1)' }, { transform: 'scale(1.35)', offset: 0.4 }, { transform: 'scale(1)' }],
    { duration: 250, easing: 'cubic-bezier(0.215, 0.61, 0.355, 1)' },
  );
}

export function viewIn(node: Element): TransitionConfig {
  return fade(node, { duration: 220, easing: cubicOut });
}

export function viewOut(node: Element): TransitionConfig {
  return fade(node, { duration: 150, easing: cubicIn });
}
