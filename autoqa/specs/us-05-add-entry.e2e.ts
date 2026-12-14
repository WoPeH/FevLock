import { rememberedVaultPath, startWithVault } from '../support/app.ts';
import { closeKeyboard, systemBack } from '../support/contexts.ts';
import { details, entryForm, entryList, generator, main } from '../support/screens/index.ts';
import { byTestId } from '../support/selectors.ts';
import { fullTime } from '../support/times.ts';
import { checkVault, pullAppFile, vaultEntries } from '../support/vault.ts';

describe('US-05 Add an entry @editing', () => {
  let source: string;

  beforeEach(async () => {
    source = await startWithVault();
  });

  it('US-05 AC1, US-16 AC4: the + button opens the add form as a full-screen sheet, Title focused @smoke', async () => {
    await main.fab().click();

    await expect(byTestId('panel')).toHaveAttribute('data-mode', 'add');
    await expect(entryForm.root()).toBeDisplayed();
    await expect(entryForm.title()).toBeFocused();
    // The sheet slides up for 260 ms; it fills the screen once it is up.
    await browser.waitUntil(() => browser.execute(() => {
      const r = document.querySelector('[data-testid="panel"]')!.getBoundingClientRect();
      return r.left <= 0 && r.top <= 0 && r.right >= window.innerWidth && r.bottom >= window.innerHeight;
    }), { timeout: 3000, timeoutMsg: 'The add form does not fill the screen' });
  });

  it('US-05 AC4: Save shows the details, puts the row at its sorted place and saves the vault @smoke', async () => {
    await main.fab().click();
    await entryForm.fill({ title: 'Mango', username: 'mango@example.org', password: 'CANARY-entry-5c1d' });

    await entryForm.saveEntry();

    await expect(details.root()).toBeDisplayed();
    await expect(details.title()).toHaveText('Mango');
    await systemBack();
    const titles = await entryList.titles();
    const at = titles.indexOf('Mango');
    expect(at).toBeGreaterThan(0);
    expect(titles[at - 1].localeCompare('Mango')).toBeLessThan(0);
    expect(titles[at + 1].localeCompare('Mango')).toBeGreaterThan(0);
    expect(await main.countValue()).toBe(21);
    const saved = checkVault(pullAppFile(rememberedVaultPath()));
    expect(saved).toMatchObject({ ok: true, entries: 21 });
    expect(saved.ok && saved.titles).toContain('Mango');
  });

  it('US-05 AC3: Generate next to the password opens the generator', async () => {
    await main.fab().click();
    await entryForm.password().click();
    await entryForm.generate().click();

    await expect(generator.root()).toBeDisplayed();
    await expect(generator.preview()).not.toHaveText('');
  });

  it('US-05 AC5: Cancel closes an empty form at once, and asks first when something was typed', async () => {
    await main.fab().click();
    await entryForm.cancel().click();
    await expect(entryForm.root()).not.toBeExisting();
    await expect(entryForm.discardDialog()).not.toBeExisting();

    await main.fab().click();
    await entryForm.title().setValue('Half typed');
    await entryForm.cancel().click();
    await expect(entryForm.discardDialog()).toBeDisplayed();
    await entryForm.keepEditing().click();
    await expect(entryForm.discardDialog()).not.toBeExisting();
    await expect(entryForm.title()).toHaveValue('Half typed');

    await entryForm.cancel().click();
    await entryForm.discardConfirm().click();
    await expect(entryForm.root()).not.toBeExisting();
    expect(await main.countValue()).toBe(20);
    // Nothing was saved.
    expect(checkVault(pullAppFile(rememberedVaultPath()))).toEqual(checkVault(source));
  });

  it('US-05 AC5: system back closes an empty form at once, and asks first when something was typed', async () => {
    await main.fab().click();
    // Title has focus, so the keyboard is open: a user's first back press closes it.
    await closeKeyboard();
    await systemBack();
    // Back closed the form; it did not send the app to the background.
    await expect(entryForm.root()).not.toBeExisting();
    await expect(main.fab()).toBeDisplayed();

    await main.fab().click();
    await entryForm.username().setValue('someone@example.org');
    await closeKeyboard();
    await systemBack();
    await expect(entryForm.discardDialog()).toBeDisplayed();
    await entryForm.discardConfirm().click();
    await expect(entryForm.root()).not.toBeExisting();
    expect(await main.countValue()).toBe(20);
  });

  it('US-05 AC6: a saved entry has its created and modified times, shown in the details', async () => {
    await main.fab().click();
    await entryForm.fill({ title: 'Kiwi' });
    const before = Date.now();
    await entryForm.saveEntry();
    const after = Date.now();

    const kiwi = vaultEntries(pullAppFile(rememberedVaultPath())).find((e) => e.title === 'Kiwi');
    expect(kiwi).toBeDefined();
    expect(kiwi!.modified).toBe(kiwi!.created);
    // The emulator's clock follows the host's; allow a minute either way.
    expect(Date.parse(kiwi!.created)).toBeGreaterThan(before - 60_000);
    expect(Date.parse(kiwi!.created)).toBeLessThan(after + 60_000);
    await expect(details.created()).toHaveText(`Created ${await fullTime(kiwi!.created)}`);
    await expect(details.modified()).toHaveText(`Modified ${await fullTime(kiwi!.modified)}`);
  });
});
