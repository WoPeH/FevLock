import { startWithVault } from '../support/app.ts';
import { closeKeyboard, systemBack } from '../support/contexts.ts';
import { pressAt, tapPoint } from '../support/gestures.ts';
import { CHARSETS, entryForm, generator, main, type CharSet } from '../support/screens/index.ts';

const SETS: Record<CharSet, RegExp> = {
  upper: /[A-Z]/,
  lower: /[a-z]/,
  digits: /[0-9]/,
  symbols: /[^A-Za-z0-9\s]/,
};
const setsIn = (password: string) => CHARSETS.filter((set) => SETS[set].test(password));

/** Records in the page when the next tap or slider move happens and when the preview changes. */
async function timePreviewChange(): Promise<void> {
  await browser.execute(() => {
    const preview = document.querySelector('[data-testid="generator-preview"]')!;
    const t = { before: preview.textContent, actedAt: 0, changedAt: 0 };
    (window as unknown as { previewTiming: typeof t }).previewTiming = t;
    const acted = () => { if (!t.actedAt) t.actedAt = performance.now(); };
    document.addEventListener('click', acted, { capture: true, once: true });
    document.addEventListener('input', acted, { capture: true, once: true });
    new MutationObserver((_, observer) => {
      if (preview.textContent !== t.before) {
        t.changedAt = performance.now();
        observer.disconnect();
      }
    }).observe(preview, { childList: true, subtree: true, characterData: true });
  });
}

/** Milliseconds from the tap to the new preview. */
async function previewDelay(): Promise<number> {
  await browser.waitUntil(() => browser.execute(() =>
    (window as unknown as { previewTiming: { changedAt: number } }).previewTiming.changedAt > 0));
  return browser.execute(() => {
    const t = (window as unknown as { previewTiming: { actedAt: number; changedAt: number } }).previewTiming;
    return t.changedAt - t.actedAt;
  });
}

describe('US-10 Generate a password @editing', () => {
  beforeEach(async () => {
    await startWithVault();
    await main.fab().click();
    await entryForm.generate().click();
    await expect(generator.root()).toBeDisplayed();
    await expect(generator.preview()).not.toHaveText('');
    await closeKeyboard();
  });

  it('US-10 AC1: Generate in the add form opens the generator with a password already made', async () => {
    await expect(generator.preview()).toHaveText(/^\S{20}$/);
    await expect(generator.use()).toBeEnabled();
  });

  it('US-10 AC1: on the phone the generator is a bottom sheet', async () => {
    const edges = await browser.execute((el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, bottom: r.bottom, width: window.innerWidth, height: window.innerHeight };
    }, (await generator.root()) as unknown as HTMLElement);

    expect(edges.left).toBeLessThanOrEqual(1);
    expect(edges.right).toBeGreaterThanOrEqual(edges.width - 1);
    expect(edges.bottom).toBeGreaterThanOrEqual(edges.height - 1);
  });

  it('US-10 AC1: a slow tap on the dimmed form closes only the sheet, not what is under the finger', async () => {
    // Held 300 ms: longer than the sheet takes to fade out.
    await pressAt(await tapPoint(await entryForm.title()), 300);

    await expect(generator.root()).not.toBeExisting();
    await expect(entryForm.root()).toBeDisplayed();
    await expect(entryForm.title()).not.toBeFocused();
  });

  it('US-10 AC2: the defaults are 20 characters with all four sets on', async () => {
    await expect(generator.lengthValue()).toHaveText('20');
    await expect(generator.length()).toHaveValue('20');
    for (const set of CHARSETS) await expect(generator.checkbox(set)).toBeSelected();
    expect(setsIn(await generator.password())).toEqual(CHARSETS);
    expect(await generator.password()).toHaveLength(20);
  });

  it('US-10 AC3: the length slider goes from 8 to 64', async () => {
    await generator.dragLength('max');
    expect(await generator.password()).toHaveLength(64);

    await generator.dragLength('min');
    expect(await generator.password()).toHaveLength(8);
  });

  it('US-10 AC3: each set turns off, but the last one that is on cannot', async () => {
    for (const set of ['upper', 'lower', 'digits'] as const) {
      const before = await generator.password();
      await generator.toggle(set).click();
      await expect(generator.checkbox(set)).not.toBeSelected();
      await generator.nextPassword(before);
    }
    await expect(generator.checkbox('symbols')).toBeDisabled();
    expect(setsIn(await generator.password())).toEqual(['symbols']);

    await generator.toggle('symbols').click();
    await expect(generator.checkbox('symbols')).toBeSelected();

    await generator.toggle('digits').click();
    await expect(generator.checkbox('symbols')).toBeEnabled();
  });

  it('US-10 AC4: the preview changes at once on Regenerate, a set and the length', async () => {
    const delays: number[] = [];
    for (const act of [
      () => generator.regenerate().click(),
      () => generator.toggle('symbols').click(),
      () => generator.dragLength('max'),
    ]) {
      await timePreviewChange();
      await act();
      delays.push(await previewDelay());
    }
    for (const delay of delays) expect(delay).toBeLessThan(300);
    expect(setsIn(await generator.password())).toEqual(['upper', 'lower', 'digits']);
    expect(await generator.password()).toHaveLength(64);
  });

  it('US-10 AC5: Use password fills the password field and closes the generator', async () => {
    const password = await generator.password();

    await generator.use().click();

    await expect(generator.root()).not.toBeExisting();
    await expect(entryForm.password()).toHaveValue(password);
  });

  it('US-10 AC6: every set that is on is in the password, even at 8 characters', async () => {
    await generator.dragLength('min');
    let password = await generator.password();
    for (let i = 0; i < 10; i++) {
      expect(setsIn(password)).toEqual(CHARSETS);
      await generator.regenerate().click();
      password = await generator.nextPassword(password);
    }

    await generator.toggle('digits').click();
    password = await generator.nextPassword(password);
    for (let i = 0; i < 10; i++) {
      expect(setsIn(password)).toEqual(['upper', 'lower', 'symbols']);
      await generator.regenerate().click();
      password = await generator.nextPassword(password);
    }
  });

  it('US-10 AC7: opened again, the generator starts from the defaults', async () => {
    await generator.dragLength('max');
    await generator.toggle('upper').click();
    await generator.toggle('symbols').click();

    await systemBack();
    await expect(generator.root()).not.toBeExisting();
    await expect(entryForm.root()).toBeDisplayed();
    await entryForm.generate().click();

    await expect(generator.lengthValue()).toHaveText('20');
    for (const set of CHARSETS) await expect(generator.checkbox(set)).toBeSelected();
    expect(await generator.password()).toHaveLength(20);
  });
});
