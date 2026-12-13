// App lifecycle for tests: each test starts from wiped app data.
import { readFileSync } from 'node:fs';
import { adb } from './adb.ts';
import { config } from './config.ts';
import { NATIVE } from './contexts.ts';
import { markTestStart } from './evidence.ts';
import { vaultIdOf } from './vault.ts';

/** Stops the app and wipes its data (vaults, config, preferences, granted URI permissions). */
export function resetAppData(): void {
  adb.shell(`am force-stop ${config.appId}`);
  adb.shell(`pm clear ${config.appId}`);
}

export async function launchApp(): Promise<void> {
  await driver.execute('mobile: activateApp', { appId: config.appId });
}

/** Wiped data, then a cold start: the state of a fresh install. Call it in each spec's
 *  beforeEach. With `launch: false` the app stays stopped, for seeding before `launchApp()`. */
export async function startFresh({ launch = true } = {}): Promise<void> {
  markTestStart();
  // Leave the WebView before its app is stopped, so the next switch reconnects to the new page.
  await driver.switchContext(NATIVE);
  resetAppData();
  if (launch) await launchApp();
}

/** Places a vault in app storage and remembers it in config.json, as if it had been opened
 *  before. Call between `startFresh({ launch: false })` and `launchApp()`. Returns the vault id. */
export function seedVault(file: string, name = 'E2E'): string {
  const vaultId = vaultIdOf(readFileSync(file));
  adb.pushToApp(config.appId, file, `vaults/${name}.fevlock`);
  const appConfig = { version: 1, vault: { path: `${appDir()}/vaults/${name}.fevlock`, vaultId, displayName: name } };
  adb.pushToApp(config.appId, Buffer.from(JSON.stringify(appConfig)), 'config.json');
  return vaultId;
}

/** The app's private folder on the device. */
export const appDir = () => `/data/user/0/${config.appId}`;

/** Reads the app's config.json, or null when there is none. */
export function readAppConfig(): Record<string, unknown> | null {
  const text = adb.runAs(config.appId, 'cat config.json 2>/dev/null || true').trim();
  return text ? JSON.parse(text) : null;
}

export const DOWNLOADS = '/sdcard/Download';

/** Puts a file into Downloads so the system file picker lists it. */
export function pushToDownloads(data: string | Buffer, fileName: string): string {
  const target = `${DOWNLOADS}/${fileName}`;
  adb.pushBytes(data, target);
  if (Number(adb.getprop('ro.build.version.sdk')) >= 29) {
    adb.shell('content call --uri content://media --method scan_volume --arg external_primary');
  } else {
    adb.shell(`am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file://${target}`);
  }
  return target;
}

/** Removes the vault files a test put into Downloads. */
export function clearDownloads(): void {
  adb.shell(`rm -f ${DOWNLOADS}/*.fevlock`);
}
