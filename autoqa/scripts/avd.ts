// Creates an AutoQA emulator (AVD) with the device the tests expect:
//   npm run autoqa:avd -- api37 | api28 [--cores N]
// A phone screen of 1080 × 2400 at 480 dpi (360 dp wide), a navigation bar, a hardware keyboard,
// 2 GB of RAM and a 6 GB data partition, on the x86_64 Google Play image. The system image must
// be installed first (`sdkmanager "<image>"`, see EMULATORS in support/config.ts). An AVD that
// already exists is left as it is. CI creates its AVDs with this script; the API 28 AVD also
// needs Android System WebView 105 (docs/testing/android-e2e-plan.md, phase 0).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism, homedir } from 'node:os';
import { join } from 'node:path';
import { EMULATORS, config, type EmulatorName } from '../support/config.ts';

const args = process.argv.slice(2);
const name = args[0] as EmulatorName;
if (!(name in EMULATORS)) {
  console.error(`Usage: npm run autoqa:avd -- ${Object.keys(EMULATORS).join(' | ')} [--cores N]`);
  process.exit(2);
}
const coresArg = args.indexOf('--cores');
const cores = coresArg >= 0 ? Number(args[coresArg + 1]) : Math.min(4, availableParallelism());
const { avd, image } = EMULATORS[name];

const win = process.platform === 'win32';
const tool = (dir: string, exe: string) => join(config.androidHome, dir, win ? `${exe}.bat` : exe);
const avdmanager = tool(join('cmdline-tools', 'latest', 'bin'), 'avdmanager');
const emulator = join(config.androidHome, 'emulator', win ? 'emulator.exe' : 'emulator');
for (const exe of [avdmanager, emulator]) {
  if (!existsSync(exe)) {
    console.error(`Not found: ${exe}. Set ANDROID_HOME and install cmdline-tools and the emulator.`);
    process.exit(1);
  }
}

const existing = execFileSync(emulator, ['-list-avds'], { encoding: 'utf8' }).split(/\r?\n/).map((l) => l.trim());
if (existing.includes(avd)) {
  console.log(`AVD ${avd} exists; left as it is.`);
  process.exit(0);
}

const avdHome = process.env.ANDROID_AVD_HOME || join(homedir(), '.android', 'avd');
const avdDir = join(avdHome, `${avd}.avd`);
// avdmanager asks whether to make a custom hardware profile: no, the settings below replace it.
execFileSync(avdmanager, ['create', 'avd', '--name', avd, '--package', image, '--path', avdDir], {
  input: 'no\n', stdio: ['pipe', 'inherit', 'inherit'], shell: win,
});
// The emulator finds an AVD through <name>.ini in the AVD home, which points to the AVD's folder.
// On GitHub's runners avdmanager writes that file under $XDG_CONFIG_HOME/.android/avd instead
// (ANDROID_AVD_HOME does not change it), so it is written here when missing.
const pointer = join(avdHome, `${avd}.ini`);
if (!existsSync(pointer)) {
  console.log(`avdmanager wrote no ${pointer}; writing it.`);
  writeFileSync(pointer, `avd.ini.encoding=UTF-8\npath=${avdDir}\ntarget=${image.split(';')[1]}\n`);
}

const HARDWARE: Record<string, string> = {
  'avd.ini.displayname': `${avd} (AutoQA)`,
  'hw.lcd.width': '1080',
  'hw.lcd.height': '2400',
  'hw.lcd.density': '480',
  'hw.mainKeys': 'no',
  'hw.keyboard': 'yes',
  'hw.ramSize': '2048',
  'hw.cpu.ncore': String(cores),
  'disk.dataPartition.size': '6G',
};
const file = join(avdDir, 'config.ini');
const kept = readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l && !(l.split('=')[0].trim() in HARDWARE));
writeFileSync(file, [...kept, ...Object.entries(HARDWARE).map(([key, value]) => `${key}=${value}`)].join('\n') + '\n');
const listed = execFileSync(emulator, ['-list-avds'], { encoding: 'utf8' }).split(/\r?\n/).map((l) => l.trim());
if (!listed.includes(avd)) {
  console.error(`The emulator does not list ${avd} after it was created in ${avdDir}.`);
  process.exit(1);
}
console.log(`Created AVD ${avd} (${image}, ${cores} cores) in ${avdDir}.`);
