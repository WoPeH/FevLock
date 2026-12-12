// Starts or stops an AutoQA emulator:  npm run autoqa:emulator -- api37 | api28 [--window]
//                                      npm run autoqa:emulator -- stop api37 | api28
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync } from 'node:fs';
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
spawn(exe, emulatorArgs, { detached: true, stdio: ['ignore', log, log] }).unref();

console.log(`Booting ${avd} as ${adb.serial}; emulator output in ${logFile}`);
const started = Date.now();
while (!adb.isBooted()) {
  if (Date.now() - started > 240_000) {
    console.error('The emulator did not finish booting within 4 minutes.');
    process.exit(1);
  }
  await new Promise((r) => setTimeout(r, 3000));
}
console.log(`${adb.serial} booted in ${Math.round((Date.now() - started) / 1000)} s (API ${adb.getprop('ro.build.version.sdk')}).`);
