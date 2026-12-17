// CI summary step (.github/workflows/android-e2e.yml): one test job's results on the run page
// ($GITHUB_STEP_SUMMARY): the totals, each failed test with the first lines of its error, and
// the secret scan.   node autoqa/scripts/ci-summary.ts <run folder> <heading>
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { countTests, testTotals } from '../support/summary.ts';

const [runDir, heading] = process.argv.slice(2);
const junit = join(runDir, 'junit');
const unescape = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|quot|apos|amp);/gi, (_, e: string) =>
  e.startsWith('#') ? String.fromCodePoint(Number(e.startsWith('#x') ? `0x${e.slice(2)}` : e.slice(1)))
    : ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[e]!);
const attr = (attrs: string, name: string) => unescape(new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1] ?? '');

const lines = [`### ${heading}`, ''];
if (!existsSync(junit)) {
  lines.push('No test results: the tests did not start. The job log shows why.');
} else {
  lines.push(`**${testTotals(junit)}**`, '');
  if (!countTests(junit)?.tests) {
    lines.push('No test ran. Unless the job log shows another error, the title filter or the areas matched no test.', '');
  }
  const failed: string[] = [];
  for (const file of readdirSync(junit).filter((f) => f.startsWith('results-') && f.endsWith('.xml'))) {
    const xml = readFileSync(join(junit, file), 'utf8');
    for (const [, attrs, body = ''] of xml.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)) {
      const failure = /<(?:failure|error)\b([^>]*)>/.exec(body);
      if (!failure) continue;
      // "Expect … to have text", then Expected and Received: the first lines, on one line.
      const message = attr(failure[1], 'message').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 3).join(' · ').slice(0, 240);
      failed.push(`- ${attr(attrs, 'name')}${message ? `: \`${message.replace(/`/g, "'")}\`` : ''}`);
    }
  }
  if (failed.length) lines.push('Failed:', '', ...failed, '');
  const scan = join(runDir, 'secret-scan.txt');
  if (existsSync(scan)) lines.push('```', readFileSync(scan, 'utf8').trim(), '```', '');
  if (failed.length) lines.push('Evidence for each failed test (screenshot, page sources, logcat) is in this job\'s artifact.', '');
}
const summary = process.env.GITHUB_STEP_SUMMARY;
if (summary) appendFileSync(summary, `${lines.join('\n')}\n`);
console.log(lines.join('\n'));
