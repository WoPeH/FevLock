// The device clipboard (US-09), through Appium (spike SP3: works on API 28 and 37).

export async function readClipboard(): Promise<string> {
  return Buffer.from(await driver.getClipboard('plaintext'), 'base64').toString('utf8');
}

/** Runs `copy` and returns what it put on the clipboard (waits until the clipboard changes). */
export async function copiedBy(copy: () => Promise<void>): Promise<string> {
  const marker = `autoqa-${Date.now()}`;
  await writeClipboard(marker);
  await copy();
  let value = marker;
  await browser.waitUntil(async () => (value = await readClipboard()) !== marker, { timeoutMsg: 'Nothing was copied' });
  return value;
}

/** Puts text on the clipboard, so a later read shows whether a copy replaced it. */
export async function writeClipboard(text: string): Promise<void> {
  await driver.setClipboard(Buffer.from(text).toString('base64'), 'plaintext');
}
