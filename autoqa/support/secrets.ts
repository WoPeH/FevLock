// Secret scan (test strategy, "Canary secrets"): every secret a test uses contains CANARY-.
// After each test, logcat, the app's folder and Downloads are pulled to the computer and
// searched for it, as UTF-8 and as UTF-16LE (Chromium stores some text that way). No command
// sent to the device contains the canary: adbd logs every shell command to logcat.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { adb } from './adb.ts';
import { config, RUN_DIR } from './config.ts';
import { DOWNLOADS } from './app.ts';

export const CANARY = 'CANARY-';
const PATTERNS = [Buffer.from(CANARY, 'latin1'), Buffer.from(CANARY, 'utf16le')];

export interface Leak {
  where: 'logcat' | 'app storage' | 'Downloads';
  /** File path for app storage and Downloads. */
  file?: string;
  /** The logcat line, or the bytes around the match with control characters as dots. */
  excerpt: string;
}

/** The bytes around each canary in `data`, as printable text. */
export function canaryExcerpts(data: Buffer): string[] {
  const found: string[] = [];
  for (const pattern of PATTERNS) {
    const utf16 = pattern.length > CANARY.length;
    for (let at = data.indexOf(pattern); at >= 0; at = data.indexOf(pattern, at + pattern.length)) {
      const slice = data.subarray(Math.max(0, at - 40), Math.min(data.length, at + pattern.length + 80));
      const text = utf16 ? slice.toString('utf16le') : slice.toString('latin1');
      found.push(text.replace(/[^\x20-\x7e]/g, '.'));
    }
  }
  return found;
}

/** Files of a tar stream (ustar, with GNU long names and pax paths). */
export function tarFiles(tar: Buffer): { name: string; data: Buffer }[] {
  const files: { name: string; data: Buffer }[] = [];
  const text = (start: number, length: number) => tar.toString('latin1', start, start + length).replace(/\0.*$/s, '');
  let longName = '';
  for (let at = 0; at + 512 <= tar.length;) {
    if (tar.subarray(at, at + 512).every((b) => b === 0)) break;
    const size = parseInt(text(at + 124, 12).trim() || '0', 8);
    const type = text(at + 156, 1);
    const prefix = text(at + 257, 6).startsWith('ustar') ? text(at + 345, 155) : '';
    const data = tar.subarray(at + 512, at + 512 + size);
    const name = longName || (prefix ? `${prefix}/${text(at, 100)}` : text(at, 100));
    longName = '';
    if (type === 'L') longName = data.toString('latin1').replace(/\0.*$/s, '');
    else if (type === 'x') longName = /\d+ path=([^\n]*)\n/.exec(data.toString('utf8'))?.[1] ?? '';
    else if (type === '0' || type === '' || type === '7') files.push({ name, data });
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

function scanTar(tar: Buffer, where: Leak['where']): Leak[] {
  return tarFiles(tar).flatMap(({ name, data }) => canaryExcerpts(data).map((excerpt) => ({ where, file: name, excerpt })));
}

/** Scans logcat since `mark`, the app's folder (with its WebView storage) and Downloads. */
export function scanForCanaries(mark: string | undefined): Leak[] {
  const leaks: Leak[] = [];
  if (mark) {
    for (const line of adb.logcatSince(mark).split('\n')) {
      if (line.includes(CANARY)) leaks.push({ where: 'logcat', excerpt: line.slice(0, 300) });
    }
  }
  leaks.push(...scanTar(adb.runBinary(['run-as', config.appId, 'tar', '-cf', '-', '.']), 'app storage'));
  leaks.push(...scanTar(adb.runBinary(['tar', '-cf', '-', '-C', DOWNLOADS, '.']), 'Downloads'));
  return leaks;
}

const RESULTS = () => join(RUN_DIR, 'secret-scan.jsonl');

/** Scans after a test and adds the result to the run's record. The next scan starts its logcat
 *  part here, unless the next test sets its own start mark. */
export function scanAfterTest(title: string): void {
  const started = Date.now();
  let leaks: Leak[];
  let error: string | undefined;
  try {
    leaks = scanForCanaries(process.env.AUTOQA_LOGCAT_MARK);
  } catch (e) {
    leaks = [];
    error = String(e);
  }
  process.env.AUTOQA_LOGCAT_MARK = adb.logcatMark();
  mkdirSync(RUN_DIR, { recursive: true });
  appendFileSync(RESULTS(), `${JSON.stringify({ title, ms: Date.now() - started, leaks, error })}\n`);
}

const xml = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!);

/** Summary of the run's scans: a console line, and a JUnit file for CI. `failed` when a canary
 *  was found or a scan could not run. */
export function secretScanSummary(junitDir: string): { line: string; failed: boolean } {
  if (!existsSync(RESULTS())) return { line: 'Secret scan: no tests scanned', failed: false };
  const scans = readFileSync(RESULTS(), 'utf8').trim().split('\n').filter(Boolean)
    .map((l) => JSON.parse(l) as { title: string; ms: number; leaks: Leak[]; error?: string });
  // Downloads is not wiped between tests: a file found there is reported once, after the first
  // test that shows it.
  const seen = new Set<string>();
  const findings = scans.flatMap((s) => [
    ...s.leaks
      .map((l) => `${l.where}${l.file ? ` ${l.file}` : ''}: ${l.excerpt}`)
      .filter((finding) => !seen.has(finding) && seen.add(finding))
      .map((finding) => `${s.title}\n  ${finding}`),
    ...(s.error ? [`${s.title}\n  scan failed: ${s.error}`] : []),
  ]);
  const total = scans.reduce((sum, s) => sum + s.ms, 0);
  const time = `${(total / 1000).toFixed(1)} s in all, ${(total / scans.length / 1000).toFixed(2)} s a test`;
  const line = findings.length
    ? `Secret scan: ${findings.length} finding(s) after ${scans.length} tests (${time}):\n${findings.join('\n')}`
    : `Secret scan: no canary in logcat, app storage or Downloads after ${scans.length} tests (${time})`;

  const name = `No canary in logcat, app storage or Downloads after any of ${scans.length} tests`;
  const failure = findings.length ? `<failure message="${xml(`${findings.length} finding(s)`)}">${xml(findings.join('\n'))}</failure>` : '';
  mkdirSync(junitDir, { recursive: true });
  writeFileSync(join(junitDir, 'secret-scan.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n'
    + `<testsuites name="secret scan" tests="1" failures="${findings.length ? 1 : 0}" errors="0" skipped="0">\n`
    + `  <testsuite name="Secret scan" tests="1" failures="${findings.length ? 1 : 0}" errors="0" skipped="0" time="${total / 1000}">\n`
    + `    <testcase classname="Secret scan" name="${xml(name)}" time="${total / 1000}">${failure}</testcase>\n`
    + '  </testsuite>\n</testsuites>\n');
  writeFileSync(join(RUN_DIR, 'secret-scan.txt'), `${line}\n`);
  return { line, failed: findings.length > 0 };
}
