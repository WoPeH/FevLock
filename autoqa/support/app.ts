// App lifecycle for tests: each test starts from wiped app data.
import { adb } from './adb.ts';
import { config } from './config.ts';
import { markTestStart } from './evidence.ts';

/** Stops the app and wipes its data (vaults, config, preferences, granted URI permissions). */
export function resetAppData(): void {
  adb.shell(`am force-stop ${config.appId}`);
  adb.shell(`pm clear ${config.appId}`);
}

export async function launchApp(): Promise<void> {
  await driver.execute('mobile: activateApp', { appId: config.appId });
}

/** Wiped data, then a cold start: the state of a fresh install. Call it in each spec's beforeEach. */
export async function startFresh(): Promise<void> {
  markTestStart();
  resetAppData();
  await launchApp();
}
