// Run setup done once by the launcher: the data-safety check and the APK install.
import { Adb, connectedSerials, fileStamp } from './adb.ts';
import { AVD_PREFIX, config } from './config.ts';
import { existsSync } from 'node:fs';

/** Throws unless the target is an emulator with a FevLock test AVD, or an allow-listed device.
 *  Tests wipe app data, so this runs before any session starts. */
export function assertSafeDevice(adb: Adb): string {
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
  if (!config.allowedSerials.includes(adb.serial)) {
    throw new Error(`AutoQA: refusing to run on physical device ${adb.serial}. Tests wipe app data; add its serial to AUTOQA_ALLOWED_SERIALS to allow it.`);
  }
  return `${adb.serial} (physical, API ${adb.getprop('ro.build.version.sdk')})`;
}

const STAMP_FILE = '/data/local/tmp/autoqa-apk-stamp';

/** Installs the APK when the device has no install of this exact file (size + modification time). */
export function ensureApkInstalled(adb: Adb): 'installed' | 'up to date' {
  if (!existsSync(config.apk)) {
    throw new Error(`AutoQA: APK not found: ${config.apk}. Build it, or set AUTOQA_APK.`);
  }
  const stamp = `${config.appId} ${fileStamp(config.apk)}`;
  const installed = adb.shell(`pm path ${config.appId} 2>/dev/null || true`).includes('package:');
  if (installed && adb.shell(`cat ${STAMP_FILE} 2>/dev/null || true`).trim() === stamp) return 'up to date';
  adb.install(config.apk);
  adb.shell(`echo '${stamp}' > ${STAMP_FILE}`);
  return 'installed';
}
