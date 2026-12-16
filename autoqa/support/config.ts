// Run settings, read once from the environment. Tests never read process.env directly.
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

export const AUTOQA_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const REPO_DIR = resolve(AUTOQA_DIR, '..');

const env = (name: string, fallback: string) => process.env[name]?.trim() || fallback;

/** Android System WebView 105 for the API 28 AVD, the oldest WebView FevLock supports (TD-04):
 *  Android 9 ships WebView 69, which cannot run the UI, and Chromedriver 137+ cannot automate
 *  Android 9. `npm run autoqa:webview` installs it after checking the APK against Google's
 *  WebView signing certificate (the certificate of the system's WebViewStub). */
const WEBVIEW_105 = {
  package: 'com.google.android.webview',
  version: '105.0.5195.136',
  certSha256: '6faf3c4140407473400934d117815a21af1cfefc5c0bee61c858bc3d72ba6fe5',
} as const;

/** Emulator profiles: created by `npm run autoqa:avd`, started by `npm run autoqa:emulator`; the
 *  port fixes the adb serial. */
export const EMULATORS = {
  api37: { avd: 'fevlock-e2e', port: 5560, image: 'system-images;android-37.0;google_apis_playstore;x86_64' },
  api28: { avd: 'fevlock-e2e-api28', port: 5562, image: 'system-images;android-28;google_apis_playstore;x86_64', webview: WEBVIEW_105 },
} as const;
export type EmulatorName = keyof typeof EMULATORS;

/** AVD names AutoQA may wipe app data on. */
export const AVD_PREFIX = 'fevlock-e2e';

export const config = {
  /** adb serial of the target device. */
  device: env('AUTOQA_DEVICE', `emulator-${EMULATORS.api37.port}`),
  /** Physical devices allowed as targets (comma-separated serials); emulators are checked by AVD name. */
  allowedSerials: env('AUTOQA_ALLOWED_SERIALS', '').split(',').map((s) => s.trim()).filter(Boolean),
  apk: resolve(env('AUTOQA_APK', join(REPO_DIR, 'src-tauri/gen/android/app/build/outputs/apk/e2e/fevlock-e2e.apk'))),
  appId: env('AUTOQA_APP_ID', 'io.github.wopeh.fevlock.e2e'),
  /** Release gate (`npm run autoqa:gate`): the x86_64 release APK from `npm run android:gate`. */
  releaseApk: resolve(env('AUTOQA_RELEASE_APK', join(REPO_DIR, 'src-tauri/gen/android/app/build/outputs/apk/gate/fevlock-release-x86_64.apk'))),
  /** Application id of release builds: the same as FevLock installed for real use. */
  releaseAppId: 'io.github.wopeh.fevlock',
  /** `all` keeps a screenshot of passing tests too; the default keeps evidence of failures only. */
  screenshots: env('AUTOQA_SCREENSHOTS', 'failures') === 'all' ? 'all' : 'failures',
  androidHome: env('ANDROID_HOME', env('ANDROID_SDK_ROOT', '')),
  appiumHome: join(AUTOQA_DIR, '.appium'),
  appiumPort: Number(env('AUTOQA_APPIUM_PORT', '4723')),
  artifactsDir: join(AUTOQA_DIR, '.artifacts'),
  /** Mocha grep for the run (a regular expression over "describe title + test title"); CI sets it
   *  from the run form. `--mochaOpts.grep` on the command line does the same. */
  grep: env('AUTOQA_GREP', ''),
  /** `1`: make_test_vault and check_vault are already built (CI builds them once, in another job). */
  prebuiltVaultTools: env('AUTOQA_PREBUILT_TOOLS', '') === '1',
} as const;

/** The run id is created by the launcher and inherited by the workers, so all write to one folder. */
const pad = (n: number) => String(n).padStart(2, '0');
const now = new Date();
process.env.AUTOQA_RUN_ID ??= `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
export const RUN_ID = process.env.AUTOQA_RUN_ID;
export const RUN_DIR = join(config.artifactsDir, RUN_ID);
