// WebdriverIO configuration for AutoQA (Android E2E). Settings come from support/config.ts.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { SevereServiceError } from 'webdriverio';
import { adb } from './support/adb.ts';
import { installCommandFixes } from './support/commands.ts';
import { config as run, RUN_DIR } from './support/config.ts';
import { assertSafeDevice, ensureApkInstalled } from './support/device.ts';
import { resetDisplay } from './support/display.ts';
import { saveEvidence } from './support/evidence.ts';
import { testTotals } from './support/summary.ts';
import { buildVaultTools } from './support/vault.ts';

process.env.APPIUM_HOME = run.appiumHome;

export const config: WebdriverIO.Config = {
  runner: 'local',
  specs: ['./specs/**/*.e2e.ts'],
  // One device, one session: tests share the emulator, so they run one at a time.
  maxInstances: 1,
  capabilities: [{
    platformName: 'Android',
    'appium:automationName': 'UiAutomator2',
    'appium:udid': run.device,
    'appium:appPackage': run.appId,
    'appium:appActivity': '.MainActivity',
    // Tests start the app themselves (support/app.ts) after wiping its data.
    'appium:autoLaunch': false,
    'appium:noReset': true,
    'appium:newCommandTimeout': 300,
    // Each WebView detail collection runs `dumpsys activity cao`, which can deadlock
    // system_server on Android 17 (API 37) and reboot the emulator. toWebview() checks that
    // the page answers instead.
    'appium:ensureWebviewsHavePages': false,
    'appium:enableWebviewDetailsCollection': false,
  }],

  hostname: '127.0.0.1',
  port: run.appiumPort,
  services: [['appium', {
    logPath: RUN_DIR,
    args: {
      address: '127.0.0.1',
      port: run.appiumPort,
      // Timestamps in wdio-appium.log, for timing problems.
      logTimestamp: true,
      // Appium downloads the Chromedriver that matches the device's WebView.
      allowInsecure: 'uiautomator2:chromedriver_autodownload',
    },
  }]],

  logLevel: 'warn',
  outputDir: RUN_DIR,
  waitforTimeout: 10_000,
  connectionRetryTimeout: 120_000,
  connectionRetryCount: 1,

  framework: 'mocha',
  mochaOpts: {
    ui: 'bdd',
    // The first run on a WebView version downloads its Chromedriver (about 25 s).
    timeout: 120_000,
  },
  reporters: [
    'spec',
    ['junit', { outputDir: join(RUN_DIR, 'junit'), outputFileFormat: ({ cid }) => `results-${cid}.xml` }],
  ],

  async onPrepare() {
    mkdirSync(RUN_DIR, { recursive: true });
    try {
      const target = assertSafeDevice(adb);
      const apk = ensureApkInstalled(adb);
      await resetDisplay(adb);
      buildVaultTools();
      console.log(`AutoQA: device ${target}; APK ${apk}; evidence in ${RUN_DIR}`);
    } catch (e) {
      // WebdriverIO only logs other errors thrown here and starts the tests anyway.
      throw new SevereServiceError(e instanceof Error ? e.message : String(e));
    }
  },

  before() {
    installCommandFixes();
  },

  async afterTest(test, _context, { passed }) {
    await saveEvidence(`${test.parent} ${test.title}`, passed);
  },

  // A failed beforeEach fails its test without an afterTest call: keep that evidence too.
  async afterHook(test, _context, { passed }) {
    if (!passed) await saveEvidence(`${test.parent} ${test.title}`, false);
  },

  onComplete() {
    console.log(testTotals(join(RUN_DIR, 'junit')));
  },
};
