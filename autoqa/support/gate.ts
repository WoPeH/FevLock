// Release gate (test strategy, "Release gate"): the release APK read with the SDK's aapt2, and
// the installed release build observed from outside the app. Release builds have no WebView
// debugging, so nothing here uses the WebView context.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { adb } from './adb.ts';
import { config } from './config.ts';

const APP = config.releaseAppId;

// ---- The APK file -------------------------------------------------------------------------

/** aapt2 from the newest build-tools in the Android SDK. */
function aapt2Path(): string {
  const exe = process.platform === 'win32' ? 'aapt2.exe' : 'aapt2';
  const dir = join(config.androidHome, 'build-tools');
  const versions = existsSync(dir) ? readdirSync(dir).filter((v) => existsSync(join(dir, v, exe))) : [];
  if (!versions.length) throw new Error(`AutoQA: aapt2 not found in ${dir}. Install the SDK's build-tools.`);
  versions.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  return join(dir, versions[versions.length - 1], exe);
}

const aapt2 = (args: string[]) =>
  execFileSync(aapt2Path(), args, { encoding: 'utf8', maxBuffer: 1 << 28 }).replace(/\r/g, '');

/** An element of a compiled XML file. Attribute names lose their namespace and resource id
 *  (`android:allowBackup` is `allowBackup`); string values lose their quotes. */
export interface XmlElement {
  name: string;
  attrs: Record<string, string>;
  children: XmlElement[];
}

/** Parses `aapt2 dump xmltree` output: `E:` lines are elements and `A:` lines attributes,
 *  nested by indent (attributes are indented less than child elements). Returns the root element. */
export function parseXmlTree(dump: string): XmlElement {
  const doc: XmlElement = { name: '#document', attrs: {}, children: [] };
  const open: { indent: number; element: XmlElement }[] = [{ indent: -1, element: doc }];
  const owner = (indent: number) => {
    while (open[open.length - 1].indent >= indent) open.pop();
    return open[open.length - 1].element;
  };
  for (const line of dump.split('\n')) {
    const m = /^( *)([EA]): (.*)$/.exec(line);
    if (!m) continue;
    const indent = m[1].length;
    if (m[2] === 'E') {
      const element: XmlElement = { name: m[3].replace(/ \(line=\d+\)$/, ''), attrs: {}, children: [] };
      owner(indent).children.push(element);
      open.push({ indent, element });
    } else {
      const eq = m[3].indexOf('=');
      const name = m[3].slice(0, eq).replace(/\(0x[0-9a-f]+\)$/, '').split(':').pop()!;
      const raw = m[3].slice(eq + 1);
      const quoted = /^"((?:[^"\\]|\\.)*)"/.exec(raw);
      owner(indent).attrs[name] = quoted ? quoted[1] : raw;
    }
  }
  if (doc.children.length !== 1) throw new Error('AutoQA: no single root element in the aapt2 xmltree output');
  return doc.children[0];
}

/** Elements named `name` anywhere below `root`, in document order. */
export function findAll(root: XmlElement, name: string): XmlElement[] {
  return root.children.flatMap((c) => [...(c.name === name ? [c] : []), ...findAll(c, name)]);
}

/** The `<manifest>` element of an APK. */
export function apkManifest(apk: string): XmlElement {
  return parseXmlTree(aapt2(['dump', 'xmltree', apk, '--file', 'AndroidManifest.xml']));
}

/** The root element of an XML resource that the manifest names (`@0x7f120000`). Release builds
 *  shorten resource paths (`res/4j.xml`), so the path is looked up in the resource table. */
export function apkXmlResource(apk: string, ref: string): XmlElement {
  const id = ref.replace(/^@/, '');
  const table = aapt2(['dump', 'resources', apk]).split('\n');
  const at = table.findIndex((l) => l.trim().startsWith(`resource ${id} `));
  const file = at >= 0 ? /\(file\) (\S+)/.exec(table[at + 1] ?? '') : null;
  if (!file) throw new Error(`AutoQA: no file for resource ${ref} in ${apk}`);
  return parseXmlTree(aapt2(['dump', 'xmltree', apk, '--file', file[1]]));
}

/** Permissions the manifest requests (`uses-permission`, `uses-permission-sdk-23`), sorted. */
export function requestedPermissions(manifest: XmlElement): string[] {
  return [...findAll(manifest, 'uses-permission'), ...findAll(manifest, 'uses-permission-sdk-23')]
    .map((e) => e.attrs.name)
    .sort();
}

// ---- The installed release build ------------------------------------------------------------

/** Stops the release build (its process ends). */
export function stopRelease(): void {
  adb.shell(`am force-stop ${APP}`);
}

/** Stops the release build and wipes its data: the state of a fresh install. */
export function resetRelease(): void {
  stopRelease();
  adb.shell(`pm clear ${APP}`);
}

export interface Launch {
  /** `TotalTime` of `am start -W`: from the launch to the activity's first frame. */
  firstFrameMs: number;
  /** `COLD`, `WARM` or `HOT`; API 28 does not report it. */
  state?: string;
}

/** Starts the stopped release build and waits for its first frame (`am start -W`). */
export function launchRelease(): Launch {
  const out = adb.shell(`am start -W -n ${APP}/.MainActivity`);
  const total = /TotalTime: (\d+)/.exec(out);
  if (!total) throw new Error(`AutoQA: no TotalTime from am start -W:\n${out}`);
  return { firstFrameMs: Number(total[1]), state: /LaunchState: (\w+)/.exec(out)?.[1] };
}

/** The welcome screen as the accessibility tree shows it: the page's heading and buttons are
 *  native nodes there (UiAutomator2 keeps an accessibility connection, so the WebView fills it in). */
export const releaseWelcome = {
  create: () => $('android=new UiSelector().className("android.widget.Button").text("Create new vault")'),
};

/** Flag names of the release build's activity window, from `dumpsys window windows`
 *  (`fl=LAYOUT_IN_SCREEN SECURE …` on API 28 and 37). */
export function activityWindowFlags(): string[] {
  const blocks = adb.shell('dumpsys window windows').split(/\n(?= {2}Window #\d+ )/);
  const block = blocks.find((b) => b.trimStart().startsWith('Window #') && b.split('\n')[0].includes(` ${APP}/`));
  if (!block) throw new Error(`AutoQA: no ${APP} activity window in dumpsys window`);
  const flags = (/\bfl=([^\n]*)/.exec(block)?.[1] ?? '').trim().split(/\s+/).filter(Boolean);
  if (!flags.length || !flags.every((f) => /^[A-Z_]+$/.test(f))) {
    throw new Error(`AutoQA: window flags not in the known format: "${flags.join(' ')}"`);
  }
  return flags;
}

/** The release build's main process id, or '' when it is not running. */
export function releasePid(): string {
  return adb.shell(`pidof ${APP} || true`).trim();
}

/** WebView debugging sockets of a process (`@webview_devtools_remote_<pid>` in /proc/net/unix):
 *  a debuggable build opens one as soon as its WebView exists. */
export function devtoolsSockets(pid: string): string[] {
  return adb.shell('cat /proc/net/unix')
    .split('\n')
    .map((l) => l.trim().split(/\s+/).pop() ?? '')
    .filter((name) => name.includes('devtools_remote') && name.endsWith(`_${pid}`));
}
