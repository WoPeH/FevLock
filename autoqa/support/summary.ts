// Totals over the run's JUnit files, printed after WebdriverIO's "Spec Files" line (which
// counts files, not tests).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function testTotals(junitDir: string): string {
  if (!existsSync(junitDir)) return 'Tests: none ran';
  let tests = 0, failed = 0, skipped = 0;
  // The reporter's files only: the secret scan writes its own (secret-scan.xml).
  for (const file of readdirSync(junitDir).filter((f) => f.startsWith('results-') && f.endsWith('.xml'))) {
    const root = /<testsuites\b([^>]*)>/.exec(readFileSync(join(junitDir, file), 'utf8'))?.[1] ?? '';
    const attr = (name: string) => Number(new RegExp(`\\b${name}="(\\d+)"`).exec(root)?.[1] ?? 0);
    tests += attr('tests');
    failed += attr('failures') + attr('errors');
    skipped += attr('skipped');
  }
  // A failing hook is reported as a failed test, so "failed" can include hooks.
  return `Tests: ${tests - failed - skipped} passed, ${failed} failed, ${skipped} skipped, ${tests} total`;
}
