import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { clearMocks } from '@tauri-apps/api/mocks';
import { cleanup } from '@testing-library/svelte';

// jsdom has no Web Animations API; Svelte transitions use `element.animate`.
// This stub finishes every animation at once.
if (!Element.prototype.animate) {
  Element.prototype.animate = function animate(): Animation {
    const animation = {
      onfinish: null as ((this: Animation, ev: AnimationPlaybackEvent) => unknown) | null,
      oncancel: null,
      finished: Promise.resolve(),
      currentTime: 0,
      playState: 'finished',
      cancel() {},
      finish() {},
      play() {},
      pause() {},
      reverse() {},
      addEventListener() {},
      removeEventListener() {},
    };
    queueMicrotask(() => animation.onfinish?.call(animation as unknown as Animation, {} as AnimationPlaybackEvent));
    return animation as unknown as Animation;
  };
}
if (!Element.prototype.getAnimations) {
  Element.prototype.getAnimations = () => [];
}

afterEach(() => {
  // Unmount first: components remove their event listeners through the mocks.
  cleanup();
  clearMocks();
  vi.useRealTimers();
});
