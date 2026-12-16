// Starts or stops an AutoQA emulator:  npm run autoqa:emulator -- api37 | api28 [--window]
//                                      npm run autoqa:emulator -- stop api37 | api28
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Adb, connectedSerials } from '../support/adb.ts';
import { EMULATORS, config, type EmulatorName } from '../support/config.ts';

const args = process.argv.slice(2);
const stop = args[0] === 'stop';
const name = (stop ? args[1] : args[0]) as EmulatorName;
if (!(name in EMULATORS)) {
  console.error(`Usage: npm run autoqa:emulator -- [stop] ${Object.keys(EMULATORS).join(' | ')} [--window]`);
  process.exit(2);
}
const { avd, port } = EMULATORS[name];
const adb = new Adb(`emulator-${port}`);
const running = connectedSerials().includes(adb.serial);

if (stop) {
  if (!running) {
    console.log(`${adb.serial} is not running.`);
    process.exit(0);
  }
  adb.run(['emu', 'kill']);
  const asked = Date.now();
  while (connectedSerials().includes(adb.serial) && Date.now() - asked < 30_000) await new Promise((r) => setTimeout(r, 1000));
  console.log(`Stopped ${adb.serial} (${avd}).`);
  process.exit(0);
}

if (running) {
  console.log(`${adb.serial} is already running (AVD ${adb.avdName()}).`);
  process.exit(0);
}

const exe = join(config.androidHome, 'emulator', process.platform === 'win32' ? 'emulator.exe' : 'emulator');
if (!existsSync(exe)) {
  console.error(`Emulator not found at ${exe}. Set ANDROID_HOME to the Android SDK folder.`);
  process.exit(1);
}
// Cold boot without snapshots: every run starts from the same device state.
const emulatorArgs = ['-avd', avd, '-port', String(port), '-no-snapshot', '-no-audio', '-no-boot-anim', '-gpu', 'swiftshader_indirect'];
if (!args.includes('--window')) emulatorArgs.push('-no-window');
mkdirSync(config.artifactsDir, { recursive: true });
const logFile = join(config.artifactsDir, `emulator-${name}.log`);
const log = openSync(logFile, 'w');
const child = spawn(exe, emulatorArgs, { detached: true, stdio: ['ignore', log, log] });
child.unref();
let exited: string | undefined;
child.on('exit', (code, signal) => { exited = signal ? `signal ${signal}` : `exit code ${code}`; });

/** Ends the script with the reason and the end of the emulator output, which says what went wrong. */
function bootFailed(reason: string): never {
  const lines = readFileSync(logFile, 'utf8').trimEnd().split('\n');
  console.error(`${reason} Last lines of ${logFile}:\n${lines.slice(-40).join('\n')}`);
  process.exit(1);
}

console.log(`Booting ${avd} as ${adb.serial}; emulator output in ${logFile}`);
const started = Date.now();
// CI runners are slower than a desktop PC (GitHub Actions sets CI=true).
const bootLimitMin = process.env.CI ? 10 : 4;
let reported = 0;
while (!adb.isBooted()) {
  const seconds = Math.round((Date.now() - started) / 1000);
  if (exited) bootFailed(`The emulator stopped (${exited}) after ${seconds} s.`);
  if (seconds > bootLimitMin * 60) bootFailed(`The emulator did not finish booting within ${bootLimitMin} minutes.`);
  if (seconds - reported >= 60) {
    reported = seconds;
    const seen = connectedSerials().includes(adb.serial) ? 'adb sees the device' : 'adb does not see the device yet';
    console.log(`Still booting after ${seconds} s; ${seen}.`);
  }
  await new Promise((r) => setTimeout(r, 3000));
}
console.log(`${adb.serial} booted in ${Math.round((Date.now() - started) / 1000)} s (API ${adb.getprop('ro.build.version.sdk')}).`);

// After boot the Google app of a Play image asks for a Google Play services update and opens a
// Play Store window. The window stays on top of FevLock, blank or unseen, and takes every touch.
// The tests need neither app: the Google app is turned off and the Play Store closed.
const GOOGLE_APP = 'com.google.android.googlequicksearchbox';
const listed = (flags: string) => adb.shell(`pm list packages ${flags} ${GOOGLE_APP}`).split('\n').includes(`package:${GOOGLE_APP}`);
if (listed('') && !listed('-d')) {
  adb.shell(`pm disable-user --user 0 ${GOOGLE_APP}`);
  // Android saves the setting about 10 s later; an emulator stopped sooner forgets it.
  await new Promise((r) => setTimeout(r, 15_000));
  console.log(`Turned off ${GOOGLE_APP}.`);
}
adb.shell('am force-stop com.android.vending');
