// The APK for the AutoQA tests (docs/testing): a debug x86_64 build for the emulator, with
// WebView debugging on, installed as io.github.wopeh.fevlock.e2e ("FevLock E2E") next to any
// normal install, and locking after 60 s without input instead of 5 minutes.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const apkDir = join(root, 'src-tauri/gen/android/app/build/outputs/apk');
const env = { ...process.env, FEVLOCK_E2E: '1', FEVLOCK_IDLE_SECS: '60' };
const result = spawnSync('npm run tauri -- android build --debug --apk --target x86_64',
  { stdio: 'inherit', env, shell: true, cwd: root });
if (result.status !== 0) process.exit(result.status ?? 1);

// The build writes to the normal debug APK path; keep a copy under its own name.
const target = join(apkDir, 'e2e/fevlock-e2e.apk');
mkdirSync(dirname(target), { recursive: true });
copyFileSync(join(apkDir, 'universal/debug/app-universal-debug.apk'), target);
console.log(`\nE2E APK: ${target}`);
