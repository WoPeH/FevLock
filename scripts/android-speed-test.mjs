// Spike S1: a phone APK that shows the unlock time and has a "Test unlock speed" panel
// (see technical-decisions.md). Same as `npm run android:apk`, with the speed test on.
import { spawnSync } from 'node:child_process';

const env = { ...process.env, FEVLOCK_KDF_BENCH: '1', VITE_FEVLOCK_KDF_BENCH: '1' };
const result = spawnSync('npm', ['run', 'android:apk'], { stdio: 'inherit', env, shell: true });
process.exit(result.status ?? 1);
