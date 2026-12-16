// Release gate (`npm run autoqa:gate`, test strategy "Release gate"): the release APK before it
// is distributed. The APK file is read with aapt2; the installed build is observed from outside
// (dumpsys, /proc, the accessibility tree), since release builds have no WebView debugging.
import { statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { adb } from '../support/adb.ts';
import { config, RUN_DIR } from '../support/config.ts';
import { waitOnNotResponding } from '../support/contexts.ts';
import { markTestStart } from '../support/evidence.ts';
import {
  activityWindowFlags, apkManifest, apkXmlResource, devtoolsSockets, findAll, launchRelease, type Launch,
  releasePid, releaseWelcome, requestedPermissions, resetRelease, stopRelease, type XmlElement,
} from '../support/gate.ts';

const APK = config.releaseApk;
const APP = config.releaseAppId;

/** AndroidX Core declares this permission and requests it for broadcast receivers registered as
 *  not exported (Android 12 and older); it is signature-level and grants no access. */
const ALLOWED_PERMISSIONS = [`${APP}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`];

/** The release build must show its first screen within this time (emulator, cold start). */
const WELCOME_TIMEOUT_MS = 10_000;
const COLD_STARTS = 3;

describe('release gate: the APK file', () => {
  let manifest: XmlElement;
  let application: XmlElement;

  before(() => {
    manifest = apkManifest(APK);
    application = findAll(manifest, 'application')[0];
  });

  it('Release gate: the APK requests only the allowed permissions, and not INTERNET', () => {
    const permissions = requestedPermissions(manifest);
    expect(permissions).not.toContain('android.permission.INTERNET');
    expect(permissions).toEqual(ALLOWED_PERMISSIONS);
  });

  it('Release gate: the APK is not debuggable', () => {
    expect(application.attrs.debuggable ?? 'false').toBe('false');
  });

  it('US-16 AC14: no cloud or ADB backup; a device transfer carries only vaults/ and config.json', () => {
    // ADB backup, and cloud backup before Android 12.
    expect(application.attrs.allowBackup).toBe('false');
    expect(application.attrs.fullBackupContent).toBe('false');
    // Android 12+: the data extraction rules (TD-04).
    const rules = apkXmlResource(APK, application.attrs.dataExtractionRules);
    const section = (name: string) =>
      findAll(rules, name).flatMap((s) => s.children.map((r) => `${r.name} ${r.attrs.domain} ${r.attrs.path}`)).sort();
    expect(rules.name).toBe('data-extraction-rules');
    expect(rules.children.map((s) => s.name).sort()).toEqual(['cloud-backup', 'device-transfer']);
    expect(section('cloud-backup')).toEqual([
      'exclude database .', 'exclude external .', 'exclude file .', 'exclude root .', 'exclude sharedpref .',
    ]);
    expect(section('device-transfer')).toEqual(['include root config.json', 'include root vaults/']);
  });
});

describe('release gate: the installed build', () => {
  interface Start extends Launch {
    /** From the launch command to the welcome screen in the accessibility tree, measured on the
     *  computer: includes adb and polling, so it is an upper bound. */
    welcomeMs: number;
  }

  /** Starts the stopped release build and waits for the welcome screen. */
  async function startToWelcome(): Promise<Start> {
    stopRelease();
    const started = Date.now();
    const launch = launchRelease();
    // On a slow emulator an "isn't responding" dialog can cover the app; Wait is tapped as it shows.
    await browser.waitUntil(async () => {
      await waitOnNotResponding();
      return releaseWelcome.create().isExisting();
    }, { timeout: WELCOME_TIMEOUT_MS, interval: 100, timeoutMsg: `No welcome screen in the accessibility tree after ${WELCOME_TIMEOUT_MS} ms` });
    return { ...launch, welcomeMs: Date.now() - started };
  }

  beforeEach(() => {
    markTestStart();
    resetRelease();
  });

  it('US-03 AC6, US-16 AC9: FLAG_SECURE is set on the app window', async () => {
    await startToWelcome();
    expect(activityWindowFlags()).toContain('SECURE');
  });

  it('Release gate: WebView debugging is off (no DevTools socket)', async () => {
    // The welcome screen is the page, so the WebView exists; a debuggable build has its socket now.
    await startToWelcome();
    const pid = releasePid();
    expect(pid).not.toBe('');
    expect(devtoolsSockets(pid)).toEqual([]);
  });

  it('US-15 AC5: the release build starts to the welcome screen; cold start times are recorded', async () => {
    const firstStart = await startToWelcome();
    const coldStarts: Start[] = [];
    for (let i = 0; i < COLD_STARTS; i++) coldStarts.push(await startToWelcome());
    for (const start of coldStarts) expect(start.state ?? 'COLD').toBe('COLD');

    const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
    const api = adb.getprop('ro.build.version.sdk');
    const result = {
      apk: APK,
      apkBytes: statSync(APK).size,
      versionName: apkManifest(APK).attrs.versionName,
      device: adb.serial,
      avd: adb.avdName(),
      api: Number(api),
      /** With wiped data, as after an install (the app's code is already compiled). */
      firstStartWipedData: firstStart,
      coldStarts,
      median: {
        firstFrameMs: median(coldStarts.map((s) => s.firstFrameMs)),
        welcomeMs: median(coldStarts.map((s) => s.welcomeMs)),
      },
    };
    writeFileSync(join(RUN_DIR, `cold-start-${adb.serial}.json`), `${JSON.stringify(result, null, 2)}\n`);
    console.log(`Cold start on ${adb.serial} (API ${api}), median of ${COLD_STARTS}: first frame ${result.median.firstFrameMs} ms, `
      + `welcome screen ${result.median.welcomeMs} ms. First start with wiped data: ${firstStart.firstFrameMs} ms, ${firstStart.welcomeMs} ms.`);
  });
});
