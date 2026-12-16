// The Android SDK's build tools: aapt2 reads an APK's manifest and resources, apksigner checks
// its signature. Both come from the newest build-tools version that has them.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './config.ts';

const win = process.platform === 'win32';

/** A file from the newest build-tools version that has it. */
function buildTool(file: string): string {
  const dir = join(config.androidHome, 'build-tools');
  const versions = existsSync(dir) ? readdirSync(dir).filter((v) => existsSync(join(dir, v, file))) : [];
  if (!versions.length) throw new Error(`AutoQA: ${file} not found in ${dir}. Install the SDK's build-tools.`);
  versions.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  return join(dir, versions[versions.length - 1], file);
}

/** Runs aapt2 and returns its output. */
export const aapt2 = (args: string[]) =>
  execFileSync(buildTool(win ? 'aapt2.exe' : 'aapt2'), args, { encoding: 'utf8', maxBuffer: 1 << 28 }).replace(/\r/g, '');

/** Runs apksigner and returns its output; throws when it fails (for `verify`: the signature does
 *  not verify). Runs its jar with Java from JAVA_HOME or the PATH, as the Windows wrapper is a
 *  batch file. */
export function apksigner(args: string[]): string {
  const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', win ? 'java.exe' : 'java') : 'java';
  // Its error output (Java's warnings, and the reason when it fails) stays in the thrown error.
  return execFileSync(java, ['-jar', buildTool(join('lib', 'apksigner.jar')), ...args], {
    encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'],
  }).replace(/\r/g, '');
}
