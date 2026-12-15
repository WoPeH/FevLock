// The APK for the AutoQA release gate (docs/testing): the release build, for x86_64 so it runs
// on the emulator. Built per ABI, so the universal phone APK (`npm run android:apk`) is left
// as it is.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const apkDir = join(root, 'src-tauri/gen/android/app/build/outputs/apk');
const result = spawnSync('npm run tauri -- android build --apk --target x86_64 --split-per-abi',
  { stdio: 'inherit', shell: true, cwd: root });
if (result.status !== 0) process.exit(result.status ?? 1);

// Keep a copy under its own name, next to the e2e APK.
const target = join(apkDir, 'gate/fevlock-release-x86_64.apk');
mkdirSync(dirname(target), { recursive: true });
copyFileSync(join(apkDir, 'x86_64/release/app-x86_64-release.apk'), target);
console.log(`\nRelease gate APK: ${target}`);
