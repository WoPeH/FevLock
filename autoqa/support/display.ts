// The device's display: settings the layout tests change, the system bars, the cutout, and the
// colours on screen (US-16 AC 7 and AC 16).
import { adb, type Adb } from './adb.ts';

export type Rect = { left: number; top: number; right: number; bottom: number };

const ANIMATION_SCALES = ['animator_duration_scale', 'transition_animation_scale', 'window_animation_scale'];

/** Accessibility › "Remove animations": it sets all three animation scales to 0 (off: 1). */
export function setRemoveAnimations(on: boolean, device: Adb = adb): void {
  for (const scale of ANIMATION_SCALES) device.shell(`settings put global ${scale} ${on ? 0 : 1}`);
}

const CUTOUT = 'com.android.internal.display.cutout.emulation.';

/** Top of the display cutout's safe area in screen pixels (0 without a cutout). API 37 reports
 *  the safe inset in `dumpsys window displays`; API 28 does not, and its `dumpsys display` gives
 *  the cutout's bounds (with a zero inset) when there is one. */
export function cutoutTop(device: Adb = adb): number {
  const inset = device.shell('dumpsys window displays').match(/DisplayCutout\{insets=Rect\(\d+, (\d+) - \d+, \d+\)/);
  if (inset) return Number(inset[1]);
  const bounds = device.shell('dumpsys display').match(/cutout DisplayCutout\{[^}]*boundingRect=Rect\(\d+, 0 - \d+, (\d+)\)/);
  return bounds ? Number(bounds[1]) : 0;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Turns off every simulated cutout; tells whether one was on. */
function removeCutouts(device: Adb): boolean {
  const enabled = device.shell('cmd overlay list android').split('\n')
    .filter((l) => l.includes('[x]') && l.includes(CUTOUT)).map((l) => l.replace('[x]', '').trim());
  for (const overlay of enabled) device.shell(`cmd overlay disable ${overlay}`);
  return enabled.length > 0;
}

/** Without a cutout the status bar keeps the cutout's height until the display configuration
 *  changes: a short change of density, and back, makes Android measure it again. */
async function remeasureSystemBars(device: Adb): Promise<void> {
  const physical = Number(device.shell('wm density').match(/Physical density: (\d+)/)?.[1]);
  device.shell(`wm density ${physical - 10}`);
  await sleep(2000);
  device.shell('wm density reset');
  await sleep(2000);
}

let statusBarBefore = 0;

/** Developer options › "Simulate a display with a cutout": `tall`, or `null` for none. Returns
 *  when the display reports the new cutout; after `null`, when the status bar has its height
 *  from before the cutout again. */
export async function simulateCutout(kind: 'tall' | null, device: Adb = adb): Promise<void> {
  const wait = async (done: () => Promise<boolean>, what: string) => {
    const started = Date.now();
    while (!(await done())) {
      if (Date.now() - started > 15_000) throw new Error(`${what} within 15 s`);
      await sleep(500);
    }
  };
  if (kind) {
    statusBarBefore = (await systemBars()).status.bottom;
    removeCutouts(device);
    device.shell(`cmd overlay enable ${CUTOUT}${kind}`);
    await wait(async () => cutoutTop(device) > 0, `The display did not report the ${kind} cutout`);
    return;
  }
  removeCutouts(device);
  await wait(async () => cutoutTop(device) === 0, 'The cutout did not go away');
  await remeasureSystemBars(device);
  await wait(async () => (await systemBars()).status.bottom === statusBarBefore, 'The status bar did not get its height back');
}

/** Run start: what a test may have changed on the device is put back, so every run starts alike. */
export async function resetDisplay(device: Adb): Promise<void> {
  setRemoveAnimations(false, device);
  if (removeCutouts(device)) await remeasureSystemBars(device);
}

/** The status and navigation bars, in screen pixels, as Android reports them. */
export async function systemBars(): Promise<{ status: Rect; navigation: Rect | null }> {
  const bars = await driver.getSystemBars() as Record<'statusBar' | 'navigationBar', { visible: boolean; x: number; y: number; width: number; height: number }>;
  const rect = (b: { x: number; y: number; width: number; height: number }) => ({ left: b.x, top: b.y, right: b.x + b.width, bottom: b.y + b.height });
  return { status: rect(bars.statusBar), navigation: bars.navigationBar.visible ? rect(bars.navigationBar) : null };
}

/** The most common colour in a screen area, as `rgb(r, g, b)`: the background, whatever icons
 *  are drawn on it. From a raw screenshot (`screencap` without `-p`: a header, then RGBA). */
export function mainColour(area: Rect, device: Adb = adb): string {
  const raw = device.runBinary(['screencap']);
  const width = raw.readUInt32LE(0);
  const height = raw.readUInt32LE(4);
  const header = raw.length - width * height * 4;
  const counts = new Map<string, number>();
  for (let y = Math.max(area.top, 0); y < Math.min(area.bottom, height); y++) {
    for (let x = Math.max(area.left, 0); x < Math.min(area.right, width); x++) {
      const i = header + (y * width + x) * 4;
      const colour = `rgb(${raw[i]}, ${raw[i + 1]}, ${raw[i + 2]})`;
      counts.set(colour, (counts.get(colour) ?? 0) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'none';
}
