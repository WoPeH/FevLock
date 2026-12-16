// App lifecycle for tests: each test starts from wiped app data.
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { adb } from './adb.ts';
import { config, RUN_DIR } from './config.ts';
import { inNative, NATIVE, toWebview } from './contexts.ts';
import { markTestStart } from './evidence.ts';
import { checkVault, TEST_PASSWORD, testVault, type TestKdf, vaultIdOf } from './vault.ts';
import { pickFromDownloads } from './picker.ts';
import { unlock } from './screens/unlock.ts';
import { welcome } from './screens/welcome.ts';

/** Stops the app and wipes its data (vaults, config, preferences, granted URI permissions). */
export function resetAppData(): void {
  adb.shell(`am force-stop ${config.appId}`);
  adb.shell(`pm clear ${config.appId}`);
}

/** Taps Wait on Android's "<app> isn't responding" dialog, as a person would, when one shows.
 *  On a slow emulator (CI runners) System UI, the launcher or a cold-starting FevLock can take
 *  more than Android's 5 s to answer; the dialog then stays and takes every touch. Wait lets
 *  the app go on (Close app would end it). Call in the native context. */
async function waitOnNotResponding(): Promise<void> {
  // The dialog in focus is the one that takes the touches. (A dialog whose app answers again
  // closes by itself.)
  const dialog = () => adb.shell("dumpsys window displays | grep -o 'mCurrentFocus=.*Application Not Responding: [^ }]*' || true").trim().replace(/^.*Application Not Responding: /, '');
  for (let shown = dialog(), tries = 0; shown && tries < 3; shown = dialog(), tries++) {
    console.warn(`Android shows "${shown} isn't responding"; tapping Wait.`);
    const wait = $('id=android:id/aerr_wait');
    if (await wait.isExisting()) await wait.click();
    await browser.waitUntil(() => !dialog(), { timeout: 5000 }).catch(() => undefined);
  }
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
  await waitOnNotResponding();
  resetAppData();
  if (launch) await launchApp();
}

/** Places a vault (made with TEST_PASSWORD) in app storage and remembers it in config.json,
 *  as if it had been opened before. Call between `startFresh({ launch: false })` and `launchApp()`. Returns the vault id. */
export function seedVault(file: string, fileName = 'E2E'): string {
  const vaultId = vaultIdOf(readFileSync(file));
  const report = checkVault(file);
  if (!report.ok) throw new Error(`Cannot seed ${file}: ${report.message}`);
  adb.pushToApp(config.appId, file, `vaults/${fileName}.fevlock`);
  // The display name is the vault's own name, as the app writes it after an unlock.
  const appConfig = { version: 1, vault: { path: `${appDir()}/vaults/${fileName}.fevlock`, vaultId, displayName: report.name } };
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

/** The names of the vault files in Downloads. */
export function downloadsVaults(): string[] {
  return adb.shell(`ls -1 ${DOWNLOADS}`).split('\n').map((n) => n.trim()).filter((n) => n.endsWith('.fevlock'));
}

/** The lasting ("persisted") permission the app holds for a `content://` address, from
 *  `dumpsys activity permissions` (same format on API 28 and 37): 1 read, 2 write, 3 both, 0 none. */
export function persistedPermission(uri: string): number {
  const blocks = adb.shell('dumpsys activity permissions').split('UriPermission{').slice(1);
  const ours = blocks.filter((b) => b.includes(` ${uri} `) && b.includes(`targetPkg=${config.appId}\n`));
  return Math.max(0, ...ours.map((b) => parseInt(b.match(/ persisted=0x([0-9a-f]+)/)?.[1] ?? '0', 16)));
}

/** Copies a file from Downloads to the run folder and returns its host path. */
export function pullFromDownloads(fileName: string): string {
  const dir = join(RUN_DIR, 'pulled');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${Date.now()}-${fileName.replace(/[\\/ ]/g, '_')}`);
  adb.run(['pull', `${DOWNLOADS}/${fileName}`, file]);
  return file;
}

/** Stops and starts the app, keeping its data (a restart, not a fresh install). */
export async function relaunchApp(): Promise<void> {
  await driver.switchContext(NATIVE);
  adb.shell(`am force-stop ${config.appId}`);
  await launchApp();
  await toWebview();
}

/** Starts from a remembered vault of `count` generated entries, unlocked unless
 *  `unlocked: false`. Returns the host path of the vault file that was seeded. */
export async function startWithVault(
  { count = 20, unlocked = true, kdf = 'minimum' }: { count?: number; unlocked?: boolean; kdf?: TestKdf } = {},
): Promise<string> {
  const source = testVault(count, { kdf });
  await startFresh({ launch: false });
  seedVault(source, 'E2E');
  await launchApp();
  await toWebview();
  if (unlocked) await unlock.unlockWith(TEST_PASSWORD);
  return source;
}

/** Starts from wiped app data with a vault of `count` generated entries in Downloads, opened
 *  with **Open existing vault** through the system picker (US-16 AC 11), unlocked unless
 *  `unlocked: false`. Returns the host path of the file that was put into Downloads. */
export async function startWithPickedVault(
  { fileName = 'Picked.fevlock', count = 20, unlocked = true }: { fileName?: string; count?: number; unlocked?: boolean } = {},
): Promise<string> {
  const source = testVault(count);
  pushToDownloads(source, fileName);
  await startFresh();
  await toWebview();
  await welcome.openButton().click();
  await pickFromDownloads(fileName);
  if (unlocked) await unlock.unlockWith(TEST_PASSWORD);
  return source;
}

/** `mobile: queryAppState`: 4 is "running in the foreground". */
const FOREGROUND = 4;
const appState = async () => Number(await inNative(() => driver.execute('mobile: queryAppState', { appId: config.appId })));

/** Whether the app is the one in front. */
export async function appInForeground(): Promise<boolean> {
  return (await appState()) === FOREGROUND;
}

/** Time in the background that locks the vault on Android (US-03 AC 3). */
export const BACKGROUND_LOCK_MS = 30_000;

/** Home, as the user presses it: the app goes to the background (Android's onPause).
 *  Returns when it has left the foreground, with the time (`Date.now()`) Home was pressed. */
export async function pressHome(): Promise<number> {
  return inNative(async () => {
    const at = Date.now();
    await driver.pressKeyCode(3);
    await driver.waitUntil(async () => (await appState()) !== FOREGROUND, { timeoutMsg: 'The app stayed in the foreground' });
    return at;
  });
}

/** Back to the app, as a tap on its icon does; waits until it is in front again. */
export async function returnToApp(): Promise<void> {
  await inNative(async () => {
    await driver.execute('mobile: activateApp', { appId: config.appId });
    await driver.waitUntil(async () => (await appState()) === FOREGROUND, { timeoutMsg: 'The app did not come to the front' });
  });
}

/** Waits until `ms` have passed since `since` (a `Date.now()` time). */
export async function pauseUntil(since: number, ms: number): Promise<void> {
  const left = since + ms - Date.now();
  if (left > 0) await browser.pause(left);
}

/** Path of the remembered vault, from config.json. */
export function rememberedVaultPath(): string {
  const vault = readAppConfig()?.vault as { path?: string } | undefined;
  if (!vault?.path) throw new Error('No vault remembered in config.json');
  return vault.path;
}
