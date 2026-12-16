// WebdriverIO configuration for the release gate (`npm run autoqa:gate`): the release APK,
// checked from outside the app (release builds have no WebView debugging). Everything else as
// in wdio.conf.ts, without the secret scan: the gate types no secrets, and the release build's
// files cannot be read.
import { join } from 'node:path';
import { SevereServiceError } from 'webdriverio';
import { adb } from './support/adb.ts';
import { config as run, RUN_DIR } from './support/config.ts';
import { assertSafeDevice, assertWebView, ensureApkInstalled } from './support/device.ts';
import { resetDisplay } from './support/display.ts';
import { saveEvidence } from './support/evidence.ts';
import { testTotals } from './support/summary.ts';
import { config as base } from './wdio.conf.ts';

const [capabilities] = base.capabilities as WebdriverIO.Capabilities[];

export const config: WebdriverIO.Config = {
  ...base,
  specs: ['./specs/**/*.gate.ts'],
  capabilities: [{ ...capabilities, 'appium:appPackage': run.releaseAppId }],

  async onPrepare() {
    try {
      const target = assertSafeDevice(adb, { physical: false });
      const webView = assertWebView(adb);
      const apk = ensureApkInstalled(adb, {
        apk: run.releaseApk,
        appId: run.releaseAppId,
        hint: 'run "npm run android:gate", or set AUTOQA_RELEASE_APK',
        replaceIncompatible: true,
      });
      await resetDisplay(adb);
      console.log(`AutoQA release gate: device ${target}, ${webView}; APK ${apk}; evidence in ${RUN_DIR}`);
    } catch (e) {
      throw new SevereServiceError(e instanceof Error ? e.message : String(e));
    }
  },

  async afterTest(test, _context, { passed }) {
    await saveEvidence(`${test.parent} ${test.title}`, passed);
  },

  async afterHook(test, _context, { passed }) {
    if (!passed) await saveEvidence(`${test.parent} ${test.title}`, false);
  },

  onComplete() {
    console.log(testTotals(join(RUN_DIR, 'junit')));
  },
};
