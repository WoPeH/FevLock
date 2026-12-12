// Per-test evidence: screenshot, page sources and logcat in .artifacts/<run>/<test>/.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { adb } from './adb.ts';
import { config, RUN_DIR } from './config.ts';
import { NATIVE, currentContext } from './contexts.ts';

// Kept in the worker's environment, not a module variable: the worker loads this module twice
// (through wdio.conf.ts and through the specs), and both copies must see the same mark.
export function markTestStart(): void {
  process.env.AUTOQA_LOGCAT_MARK = adb.logcatMark();
}

const folderName = (title: string) => title.replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').slice(0, 100);

/** Saves evidence of a finished test: everything on failure, a screenshot only on success with AUTOQA_SCREENSHOTS=all. */
export async function saveEvidence(fullTitle: string, passed: boolean): Promise<void> {
  if (passed && config.screenshots !== 'all') return;
  const dir = join(RUN_DIR, folderName(fullTitle));
  mkdirSync(dir, { recursive: true });
  const attempt = <T>(what: string, fn: () => T) => {
    try { return fn(); } catch (e) { writeFileSync(join(dir, `${what}.error.txt`), String(e)); return undefined; }
  };
  attempt('screenshot', () => writeFileSync(join(dir, 'screenshot.png'), adb.screencap()));
  if (passed) return;
  attempt('logcat', () => writeFileSync(join(dir, 'logcat.txt'), adb.logcatSince(process.env.AUTOQA_LOGCAT_MARK ?? '')));
  // Page source of the current context first; then the other one, since a failure in a picker
  // needs the native tree and a failure in the app needs the DOM.
  try {
    const start = await currentContext();
    writeFileSync(join(dir, start === NATIVE ? 'native.xml' : 'webview.html'), await driver.getPageSource());
    if (start !== NATIVE) {
      await driver.switchContext(NATIVE);
      writeFileSync(join(dir, 'native.xml'), await driver.getPageSource());
      await driver.switchContext(start);
    }
  } catch (e) {
    writeFileSync(join(dir, 'page-source.error.txt'), String(e));
  }
}
