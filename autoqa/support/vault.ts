// Test vaults: made by `make_test_vault`, checked by `check_vault` (crates/fevlock-core/examples).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { adb } from './adb.ts';
import { config, REPO_DIR, RUN_DIR } from './config.ts';

/** Master password of every generated vault: a canary, so a leak is found by a scan. */
export const TEST_PASSWORD = 'CANARY-master-7f3a';

const exe = (name: string) => join(REPO_DIR, 'target', 'debug', 'examples', process.platform === 'win32' ? `${name}.exe` : name);

/** Builds the two tools (seconds when up to date). Run once per test run, before the tests. */
export function buildVaultTools(): void {
  execFileSync('cargo', ['build', '-q', '-p', 'fevlock-core', '--example', 'make_test_vault', '--example', 'check_vault'],
    { cwd: REPO_DIR, stdio: ['ignore', 'ignore', 'pipe'], timeout: 600_000 });
}

/** A vault file with `count` generated entries (minimum KDF settings, so it unlocks at once).
 *  Made once per run and size; the same seed gives the same titles. */
export function testVault(count = 20, seed = 1): string {
  const dir = join(RUN_DIR, 'vaults');
  const file = join(dir, `test-${count}-${seed}.fevlock`);
  if (!existsSync(file)) {
    mkdirSync(dir, { recursive: true });
    execFileSync(exe('make_test_vault'), [file, String(count), TEST_PASSWORD, String(seed)], { stdio: 'ignore' });
  }
  return file;
}

export type VaultReport =
  | { ok: true; vaultId: string; name: string; entries: number; favorites: number; groups: number; titles: string[]; contentHash: string }
  | { ok: false; error: 'NotFound' | 'Io' | 'NotAVault' | 'NewerVersion' | 'UnsupportedSettings' | 'WrongPassword'; message: string };

/** Opens a vault file outside the app and reports what it holds, or why it can't be opened. */
export function checkVault(file: string, password = TEST_PASSWORD): VaultReport {
  try {
    return JSON.parse(execFileSync(exe('check_vault'), [file, password], { encoding: 'utf8' }));
  } catch (e) {
    const stdout = (e as { stdout?: string }).stdout;
    if (stdout) return JSON.parse(stdout);
    throw e;
  }
}

/** Copies a file from the app's private folder (relative or absolute path) to the run folder
 *  and returns its host path. */
export function pullAppFile(relPath: string): string {
  const dir = join(RUN_DIR, 'pulled');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${Date.now()}-${relPath.replace(/[\\/ ]/g, '_')}`);
  // adb quotes each argument itself (a path with spaces stays one argument).
  const bytes = adb.runBinary(['run-as', config.appId, 'cat', relPath]);
  // A failed `cat` still returns output (its error text): compare with the size on the device.
  const size = Number(adb.runAs(config.appId, `stat -c %s '${relPath}'`).trim());
  if (bytes.length !== size) throw new Error(`Could not read ${relPath} from app storage: got ${bytes.length} of ${size} bytes`);
  writeFileSync(file, bytes);
  return file;
}

/** SHA-256 of a file on the device (app-relative path when `inApp`, else an absolute path). */
export function deviceSha256(path: string, inApp = false): string {
  const out = inApp ? adb.runAs(config.appId, `sha256sum ${path}`) : adb.shell(`sha256sum ${path}`);
  return out.trim().split(/\s+/)[0];
}

export function vaultIdOf(bytes: Buffer): string {
  const h = bytes.subarray(10, 26).toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
