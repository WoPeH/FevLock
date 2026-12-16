// Run setup done once by the launcher: the data-safety check and the APK install.
import { Adb, connectedSerials, fileStamp } from './adb.ts';
import { AVD_PREFIX, config } from './config.ts';
import { existsSync } from 'node:fs';

/** Throws unless the target is an emulator with a FevLock test AVD, or an allow-listed device
 *  (with `physical: false`, never a physical device). Tests wipe app data, so this runs before
 *  any session starts. */
export function assertSafeDevice(adb: Adb, { physical = true } = {}): string {
  if (!connectedSerials().includes(adb.serial)) {
    throw new Error(`AutoQA: device ${adb.serial} is not connected. Start one with "npm run autoqa:emulator -- api37" or set AUTOQA_DEVICE.`);
  }
  if (adb.serial.startsWith('emulator-')) {
    const avd = adb.avdName();
    if (!avd.startsWith(AVD_PREFIX)) {
      throw new Error(`AutoQA: refusing to run on ${adb.serial} (AVD "${avd}"). Tests wipe app data; only AVDs named ${AVD_PREFIX}* are allowed.`);
    }
    return `${adb.serial} (AVD ${avd}, API ${adb.getprop('ro.build.version.sdk')})`;
  }
  if (!physical) {
    throw new Error(`AutoQA: refusing to run on physical device ${adb.serial}. The release build has the application id of FevLock installed for real use, and the release gate wipes its data; it runs on AutoQA emulators only.`);
  }
  if (!config.allowedSerials.includes(adb.serial)) {
    throw new Error(`AutoQA: refusing to run on physical device ${adb.serial}. Tests wipe app data; add its serial to AUTOQA_ALLOWED_SERIALS to allow it.`);
  }
  return `${adb.serial} (physical, API ${adb.getprop('ro.build.version.sdk')})`;
}

/** The WebView the device's apps use (`dumpsys webviewupdate`). */
export function currentWebView(adb: Adb): { package: string; version: string } | undefined {
  const found = /Current WebView package \(name, version\): \(([^,]+), ([^)]+)\)/.exec(adb.shell('dumpsys webviewupdate'));
  return found ? { package: found[1].trim(), version: found[2].trim() } : undefined;
}

/** Throws unless the device's WebView can run FevLock: 105 or newer (TD-04). On older ones, such
 *  as Android 9's WebView 69, the page stays empty and every test would fail on a timeout. */
export function assertWebView(adb: Adb): string {
  const webView = currentWebView(adb);
  if (!webView || !(Number(webView.version.split('.')[0]) >= 105)) {
    throw new Error(`AutoQA: the device's WebView is ${webView ? `${webView.package} ${webView.version}` : 'unknown'}; FevLock needs 105 or newer. On the API 28 AVD: npm run autoqa:webview -- api28 <WebView APK> (autoqa/README.md).`);
  }
  return `WebView ${webView.version}`;
}

/** One stamp per application id, so e2e and release gate runs do not reinstall each other's APK. */
const stampFile = (appId: string) => `/data/local/tmp/autoqa-apk-stamp-${appId}`;

/** Installs the APK when the device has no install of this exact file (size + modification time).
 *  With `replaceIncompatible`, an install signed with another key is uninstalled first (its data
 *  goes with it). */
export function ensureApkInstalled(
  adb: Adb,
  { apk = config.apk, appId = config.appId, hint = 'set AUTOQA_APK', replaceIncompatible = false } = {},
): 'installed' | 'up to date' {
  if (!existsSync(apk)) {
    throw new Error(`AutoQA: APK not found: ${apk}. Build it, or ${hint}.`);
  }
  const stamp = `${appId} ${fileStamp(apk)}`;
  const installed = adb.shell(`pm path ${appId} 2>/dev/null || true`).includes('package:');
  if (installed && adb.shell(`cat ${stampFile(appId)} 2>/dev/null || true`).trim() === stamp) return 'up to date';
  try {
    adb.install(apk);
  } catch (e) {
    if (!replaceIncompatible || !String(e).includes('INSTALL_FAILED_UPDATE_INCOMPATIBLE')) throw e;
    adb.run(['uninstall', appId]);
    adb.install(apk);
  }
  adb.shell(`echo '${stamp}' > ${stampFile(appId)}`);
  return 'installed';
}
