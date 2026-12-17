// WebdriverIO configuration for AutoQA (Android E2E). Settings come from support/config.ts.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { SevereServiceError } from 'webdriverio';
import { adb } from './support/adb.ts';
import { installCommandFixes } from './support/commands.ts';
import { config as run, RUN_DIR } from './support/config.ts';
import { assertSafeDevice, assertWebView, ensureApkInstalled } from './support/device.ts';
import { resetDisplay } from './support/display.ts';
import { saveEvidence } from './support/evidence.ts';
import { scanAfterTest, secretScanSummary } from './support/secrets.ts';
import { countTests, testTotals } from './support/summary.ts';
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
    ...(run.grep ? { grep: run.grep } : {}),
  },
  reporters: [
    'spec',
    // suiteNameFormat: names keep their punctuation ("US-02 AC11: …"); the reporter's default
    // splits them at anything but letters and digits.
    ['junit', { outputDir: join(RUN_DIR, 'junit'), outputFileFormat: ({ cid }) => `results-${cid}.xml`, suiteNameFormat: /[\x00-\x1f]+/ }],
  ],

  async onPrepare() {
    mkdirSync(RUN_DIR, { recursive: true });
    try {
      const target = assertSafeDevice(adb);
      const webView = assertWebView(adb);
      const apk = ensureApkInstalled(adb);
      await resetDisplay(adb);
      // Room for a whole test's log, for the secret scan and failure evidence (default 2 MiB).
      adb.run(['logcat', '-G', '8M']);
      if (!run.prebuiltVaultTools) buildVaultTools();
      console.log(`AutoQA: device ${target}, ${webView}; APK ${apk}; evidence in ${RUN_DIR}`);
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
    scanAfterTest(`${test.parent} ${test.title}`);
  },

  // A failed beforeEach fails its test without an afterTest call: keep that evidence and scan too.
  async afterHook(test, _context, { passed }) {
    if (passed) return;
    await saveEvidence(`${test.parent} ${test.title}`, false);
    scanAfterTest(`${test.parent} ${test.title}`);
  },

  // A canary found by the secret scan fails the run: WebdriverIO turns an error thrown here into
  // exit code 1. So does a run that ended without errors but ran no test: a filter that matched
  // nothing would otherwise pass with nothing tested.
  onComplete(exitCode) {
    const junit = join(RUN_DIR, 'junit');
    console.log(testTotals(junit));
    const scan = secretScanSummary(junit);
    console.log(scan.line);
    if (scan.failed) throw new Error('Secret scan: a canary was found (see above)');
    if (exitCode === 0 && !countTests(junit)?.tests) {
      // WebdriverIO does not print the error's message: print it first.
      console.log('No test matched this selection: check the grep (the run form\'s title filter or areas).');
      throw new Error('No test ran (see above)');
    }
  },
};
