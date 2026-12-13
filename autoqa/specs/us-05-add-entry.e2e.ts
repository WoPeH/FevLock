import { rememberedVaultPath, startWithVault } from '../support/app.ts';
import { systemBack } from '../support/contexts.ts';
import { details, entryForm, entryList, main } from '../support/screens/index.ts';
import { byTestId } from '../support/selectors.ts';
import { checkVault, pullAppFile } from '../support/vault.ts';

describe('US-05 Add an entry @editing', () => {
  beforeEach(async () => {
    await startWithVault();
  });

  it('US-05 AC1, US-16 AC4: the + button opens the add form as a full-screen sheet, Title focused @smoke', async () => {
    await main.fab().click();

    await expect(byTestId('panel')).toHaveAttribute('data-mode', 'add');
    await expect(entryForm.root()).toBeDisplayed();
    await expect(entryForm.title()).toBeFocused();
    const fills = await browser.execute(() => {
      const r = document.querySelector('[data-testid="panel"]')!.getBoundingClientRect();
      return r.left <= 0 && r.top <= 0 && r.right >= window.innerWidth && r.bottom >= window.innerHeight;
    });
    expect(fills).toBe(true);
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
});
