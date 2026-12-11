// What the app runs on. Read once at start; tests mock this module.

/** The Android app (US-16). The Android WebView always says "Android" in its user agent. */
export const isAndroid = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

/**
 * Builds for spike S1 (`npm run android:speed-test`): show the unlock time and the
 * "Test unlock speed" panel, so the result can be read on a phone without a cable.
 */
export const kdfBenchEnabled = import.meta.env.VITE_FEVLOCK_KDF_BENCH === '1';
