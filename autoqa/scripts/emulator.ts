// Starts or stops an AutoQA emulator:  npm run autoqa:emulator -- api37 | api28 [--window]
//                                      npm run autoqa:emulator -- stop api37 | api28
import { spawn, type ChildProcess } from 'node:child_process';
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
// The emulator has to outlive this script, so it is started detached. Not on Windows: there a
// detached emulator has no console, and its QEMU program opens a terminal window of its own, on
// top of everything. There cmd.exe starts it, in a console without a window (windowsHide), and
// writes its output to the log; when this script exits, Node ends cmd.exe but not the emulator.
let child: ChildProcess;
if (process.platform === 'win32') {
  child = spawn('cmd.exe', ['/d', '/s', '/c', `""${exe}" ${emulatorArgs.join(' ')} >"${logFile}" 2>&1"`],
    { stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true });
} else {
  const log = openSync(logFile, 'w');
  child = spawn(exe, emulatorArgs, { detached: true, stdio: ['ignore', log, log] });
}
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
// On CI runners Android 17's adbd restarts just as boot completes: for a few seconds the device
// is offline, then authorizing, then gone from adb, then back. The first commands after
// `sys.boot_completed` sometimes fell into that gap and ended the script (3 of 7 boots), so
// the boot counts once adb has answered for 10 s in a row.
const STEADY_MS = 10_000;
let steadySince = Date.now();
let dropped = false;
while (Date.now() - steadySince < STEADY_MS) {
  const seconds = Math.round((Date.now() - started) / 1000);
  if (exited) bootFailed(`The emulator stopped (${exited}) after ${seconds} s.`);
  if (seconds > bootLimitMin * 60) bootFailed(`adb did not stay connected to the emulator within ${bootLimitMin} minutes.`);
  if (!adb.isBooted()) {
    if (!dropped) console.log(`adb lost ${adb.serial} after ${seconds} s, as boot completed; waiting until it stays connected.`);
    dropped = true;
    steadySince = Date.now();
  }
  await new Promise((r) => setTimeout(r, 1000));
}
console.log(`${adb.serial} booted in ${Math.round((Date.now() - started) / 1000)} s (API ${adb.getprop('ro.build.version.sdk')}).`);

// Two Google apps of the Play image get in the tests' way, and the tests need neither, so they
// are turned off (`pm enable <package>` turns one on again):
// - The Google app asks for a Google Play services update after boot and opens a Play Store
//   window, which stays on top of FevLock, blank or unseen, and takes every touch.
// - The Play Store updates Google's apps in the background; on a fresh emulator a dozen,
//   Play services among them. Each install holds the package manager, so the `pm clear` before
//   each test waited for minutes on a slow CI runner. Closing it is not enough: a broadcast
//   starts it again within minutes.
const IN_THE_WAY = ['com.google.android.googlequicksearchbox', 'com.android.vending'];
const listed = (pkg: string, flags: string) => adb.shell(`pm list packages ${flags} ${pkg}`).split('\n').includes(`package:${pkg}`);
const turnOff = IN_THE_WAY.filter((pkg) => listed(pkg, '') && !listed(pkg, '-d'));
for (const pkg of turnOff) adb.shell(`pm disable-user --user 0 ${pkg}`);
if (turnOff.length) {
  // Android saves the setting about 10 s later; an emulator stopped sooner forgets it.
  await new Promise((r) => setTimeout(r, 15_000));
  console.log(`Turned off ${turnOff.join(' and ')}.`);
}

// Android 9 compiles some apps again a minute or more after boot (BackgroundDexOptService's
// post-boot job). While it compiles it holds the package manager, so `pm clear` before each test
// waits: on a fresh emulator on a slow CI runner it took minutes, and the tests that started
// meanwhile failed. The job is started now and awaited. Newer Android versions have no such job.
const postBootCompile = () => adb.shell("dumpsys jobscheduler | grep -c 'JOB #1000/801: .*BackgroundDexOptService' || true").trim() !== '0';
if (postBootCompile()) {
  const since = Date.now();
  const limitMin = process.env.CI ? 15 : 5;
  adb.shell('cmd jobscheduler run -f android 801');
  while (postBootCompile() && Date.now() - since < limitMin * 60_000) await new Promise((r) => setTimeout(r, 2000));
  const seconds = Math.round((Date.now() - since) / 1000);
  console.log(postBootCompile()
    ? `Android's post-boot app compile still runs after ${limitMin} min; going on.`
    : `Android's post-boot app compile finished in ${seconds} s.`);
}
