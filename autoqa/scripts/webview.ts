// Installs Android System WebView 105 on the API 28 emulator, which ships WebView 69:
//   npm run autoqa:webview -- api28 <path to the WebView APK>
// The APK is Google's and is not in this repository; CI downloads it (README, "API 28 in CI").
// Before the install: aapt2 reads its package, version and native code, and apksigner checks its
// signature, which must be made with Google's WebView certificate. The emulator must be running;
// one that already uses this WebView is left as it is.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Adb, connectedSerials } from '../support/adb.ts';
import { EMULATORS, type EmulatorName } from '../support/config.ts';
import { currentWebView } from '../support/device.ts';
import { aapt2, apksigner } from '../support/sdk.ts';

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const [name, path] = process.argv.slice(2);
const profile = EMULATORS[name as EmulatorName];
if (!profile || !('webview' in profile) || !path) {
  console.error('Usage: npm run autoqa:webview -- api28 <path to the WebView APK>');
  process.exit(2);
}
const want = profile.webview;
const named = (w?: { package: string; version: string }) => (w ? `${w.package} ${w.version}` : 'no WebView');
// npm runs this script in autoqa/; a relative path is meant from where npm was started.
const apk = resolve(process.env.INIT_CWD ?? process.cwd(), path);

const adb = new Adb(`emulator-${profile.port}`);
if (!connectedSerials().includes(adb.serial) || !adb.isBooted()) {
  fail(`${adb.serial} is not running. Start it with "npm run autoqa:emulator -- ${name}".`);
}
const before = currentWebView(adb);
if (before?.package === want.package && before.version === want.version) {
  console.log(`${adb.serial} already uses ${named(want)}.`);
  process.exit(0);
}

if (!existsSync(apk)) fail(`Not found: ${apk}`);
const badging = aapt2(['dump', 'badging', apk]);
const pkg = /^package: name='([^']*)'.*?versionName='([^']*)'/m.exec(badging);
if (pkg?.[1] !== want.package || pkg[2] !== want.version) {
  fail(`${apk} is ${pkg ? `${pkg[1]} ${pkg[2]}` : 'not an APK aapt2 can read'}, not ${named(want)}.`);
}
const code = /^native-code: (.*)$/m.exec(badging)?.[1] ?? '';
if (!code.includes("'x86_64'")) fail(`${apk} has no x86_64 code (native-code: ${code || 'none'}).`);
let signers = '';
try {
  signers = apksigner(['verify', '--print-certs', apk]);
} catch (e) {
  const reason = String((e as { stderr?: unknown }).stderr ?? e).split('\n').filter((l) => l.trim() && !l.startsWith('WARNING:'));
  fail(`${apk}: the signature does not verify.\n${reason.join('\n')}`);
}
// Every certificate apksigner names, except Google Play's source stamp, must be Google's WebView
// certificate. Older apksigner versions write "Signer #1 certificate SHA-256 digest: …", newer
// ones a line per signature scheme ("V3.0 Signer: certificate SHA-256 digest: …").
const certs = [...new Set([...signers.matchAll(/^(.*?):? ?certificate SHA-256 digest: ([0-9a-f]+)$/gm)]
  .filter((m) => !m[1].startsWith('Source Stamp')).map((m) => m[2]))];
if (certs.length !== 1 || certs[0] !== want.certSha256) {
  fail(`${apk} is not signed with Google's WebView certificate alone (SHA-256 ${certs.join(', ') || 'none'}; expected ${want.certSha256}). apksigner says:\n${signers.trim()}`);
}
console.log(`${apk}: ${named(want)}, x86_64, signed with Google's WebView certificate.`);

// Android 9 keeps the WebView package it chose; the update is installed, enabled and chosen.
adb.shell('cmd webviewupdate enable-redundant-packages');
adb.install(apk);
adb.shell(`pm enable ${want.package}`);
const answer = adb.shell(`cmd webviewupdate set-webview-implementation ${want.package}`).trim();
const after = currentWebView(adb);
if (after?.package !== want.package || after.version !== want.version) {
  fail(`After the install ${adb.serial} uses ${named(after)} ("${answer}").`);
}
console.log(`${adb.serial} now uses ${named(after)} (before: ${named(before)}).`);
