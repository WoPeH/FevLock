// Installs the Appium driver into autoqa/.appium (APPIUM_HOME). Run once:  npm run autoqa:setup
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { config } from '../support/config.ts';

const UIAUTOMATOR2 = 'uiautomator2@10.8.3';
const appium = createRequire(import.meta.url).resolve('appium');
const env = { ...process.env, APPIUM_HOME: config.appiumHome };
const list = execFileSync(process.execPath, [appium, 'driver', 'list', '--installed', '--json'], { env, encoding: 'utf8' });
const installed = JSON.parse(list).uiautomator2?.version;
if (installed === UIAUTOMATOR2.split('@')[1]) {
  console.log(`UiAutomator2 driver ${installed} is installed in ${config.appiumHome}.`);
} else {
  if (installed) execFileSync(process.execPath, [appium, 'driver', 'uninstall', 'uiautomator2'], { env, stdio: 'inherit' });
  execFileSync(process.execPath, [appium, 'driver', 'install', UIAUTOMATOR2], { env, stdio: 'inherit' });
}
