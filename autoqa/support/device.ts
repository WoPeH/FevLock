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
