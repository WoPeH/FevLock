// CI plan step (.github/workflows/android-e2e.yml): turns the run form into what the test jobs
// run. Reads the form from environment variables and writes to $GITHUB_OUTPUT:
//   apis   JSON list of emulator profiles for the job matrix (["api37"])
//   grep   Mocha grep over "describe title + test title" (AUTOQA_GREP); empty runs everything
//   label  what runs, for the run page
//   gate   "true" when the release gate runs too
// A push runs the smoke tests on API 37 without @timing. Runs with plain Node (no packages
// installed). @timing tests depend on the emulator's speed (short app timers, frame timing):
// on GitHub's 4-vCPU runners they fail now and then, on a private repository's 2-vCPU runner
// most of the time.
import { appendFileSync } from 'node:fs';

/** Area tags (test strategy §8) and the form inputs that tick them. */
const AREAS = ['access', 'browse', 'editing', 'details', 'groups', 'android-platform', 'save-problems', 'security'];
const SUITES = ['Smoke only', 'Full regression', 'Areas ticked below'];

const env = (name: string) => process.env[name]?.trim() ?? '';
const ticked = (name: string) => env(name) === 'true';

/** Any of the tags, not followed by more of a tag name (`@details`, not `@details-x`). */
const tags = (names: string[]) => `(?:${names.map((n) => `@${n}`).join('|')})(?![\\w-])`;
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function plan(): { apis: string[]; grep: string; label: string; gate: boolean } {
  if (env('EVENT') !== 'workflow_dispatch') {
    return { apis: ['api37'], grep: `^(?=.*${tags(['smoke'])})(?!.*${tags(['timing'])})`, label: 'Smoke only (push), without @timing', gate: false };
  }

  const apis = ['api37', 'api28'].filter((api) => ticked(api.toUpperCase()));
  if (!apis.length) throw new Error('Tick at least one API level.');
  if (apis.includes('api28') && !ticked('WEBVIEW_TOKEN_SET')) {
    throw new Error('API 28 needs the WEBVIEW_APK_TOKEN secret to download WebView 105 (autoqa/README.md, "API 28 in CI").');
  }
  const suite = env('SUITE');
  if (!SUITES.includes(suite)) throw new Error(`Unknown suite "${suite}".`);

  // One regular expression: a lookahead for each condition a title must meet.
  const conditions: string[] = [];
  let label = suite;
  if (suite === 'Smoke only') conditions.push(`(?=.*${tags(['smoke'])})`);
  if (suite === 'Areas ticked below') {
    const areas = AREAS.filter((area) => ticked(`AREA_${area.toUpperCase().replace('-', '_')}`));
    if (!areas.length) throw new Error('"Areas ticked below" needs at least one ticked area.');
    conditions.push(`(?=.*${tags(areas)})`);
    label = `Areas ${areas.map((a) => `@${a}`).join(', ')}`;
  }
  if (ticked('SKIP_SLOW') && suite !== 'Smoke only') {
    conditions.push(`(?!.*${tags(['slow'])})`);
    label += ', without @slow';
  }
  if (ticked('SKIP_TIMING')) {
    conditions.push(`(?!.*${tags(['timing'])})`);
    label += ', without @timing';
  }
  const title = env('TITLE');
  if (title) {
    conditions.push(`(?=.*${literal(title)})`);
    label += `, titles containing "${title}"`;
  }
  return { apis, grep: conditions.length ? `^${conditions.join('')}` : '', label, gate: ticked('GATE') };
}

try {
  const { apis, grep, label, gate } = plan();
  const output = process.env.GITHUB_OUTPUT;
  const lines = [`apis=${JSON.stringify(apis)}`, `grep=${grep}`, `label=${label}`, `gate=${gate}`];
  if (output) appendFileSync(output, `${lines.join('\n')}\n`);
  console.log(lines.join('\n'));
} catch (e) {
  // Shown as an error on the run page.
  console.log(`::error title=Run form::${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}
