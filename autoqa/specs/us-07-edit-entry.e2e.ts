import { Key } from 'webdriverio';
import { rememberedVaultPath, startWithVault } from '../support/app.ts';
import { copiedBy } from '../support/clipboard.ts';
import { closeKeyboard, systemBack } from '../support/contexts.ts';
import { details, DOTS, entryForm, entryList, generator } from '../support/screens/index.ts';
import { fullTime } from '../support/times.ts';
import { checkVault, deviceSha256, pullAppFile, vaultEntries, type VaultEntry } from '../support/vault.ts';

describe('US-07 Edit an entry @editing', () => {
  let source: string;
  /** An entry with every field set, open in the details. */
  let entry: VaultEntry;

  beforeEach(async () => {
    source = await startWithVault();
    entry = vaultEntries(source).find((e) => e.username && e.hasPassword && e.url && e.notes)!;
    await entryList.open(entry.title);
  });

  /** The password as Rust copies it: the page never holds it. */
  const copyPassword = () => copiedBy(() => details.copyPasswordLarge().click());
  const savedEntry = (id: string) => vaultEntries(pullAppFile(rememberedVaultPath())).find((e) => e.id === id);

  it('US-07 AC1, AC2: Edit opens the form filled in; the password is "Unchanged" and not in the page', async () => {
    const stored = await copyPassword();

    await details.edit().click();

    await expect(entryForm.root()).toHaveAttribute('data-mode', 'edit');
    await expect(entryForm.title()).toHaveValue(entry.title);
    await expect(entryForm.username()).toHaveValue(entry.username);
    await expect(entryForm.url()).toHaveValue(entry.url);
    await expect(entryForm.notes()).toHaveValue(entry.notes);
    expect(await entryForm.groupName()).toBe(entry.group);
    await expect(entryForm.password()).toHaveValue('');
    await expect(entryForm.password()).toHaveAttribute('data-state', 'unchanged');
    await expect(entryForm.password()).toHaveAttribute('placeholder', DOTS);
    await expect(entryForm.passwordHint()).toHaveText('Unchanged');
    expect(await browser.execute(() => document.documentElement.outerHTML)).not.toContain(stored);
  });

  it('US-07 AC3: a typed password replaces the old one', async () => {
    await details.edit().click();
    await entryForm.password().setValue('CANARY-entry-typed-81');
    await expect(entryForm.password()).toHaveAttribute('data-state', 'set');
    await expect(entryForm.passwordHint()).not.toBeExisting();

    await entryForm.saveEntry();

    expect(await copyPassword()).toBe('CANARY-entry-typed-81');
  });

  it('US-07 AC3: a generated password replaces the old one', async () => {
    await details.edit().click();
    await entryForm.generate().click();
    await expect(generator.preview()).not.toHaveText('');
    const generated = await generator.preview().getText();
    await generator.use().click();
    await expect(entryForm.password()).toHaveValue(generated);

    await entryForm.saveEntry();

    expect(await copyPassword()).toBe(generated);
  });

  it('US-07 AC4: the eye fetches the stored password, and the field becomes editable', async () => {
    const stored = await copyPassword();
    await details.edit().click();

    await entryForm.passwordToggle().click();

    await expect(entryForm.password()).toHaveValue(stored);
    await expect(entryForm.password()).toHaveAttribute('data-state', 'set');
    await entryForm.password().addValue('-x');
    await entryForm.saveEntry();
    expect(await copyPassword()).toBe(`${stored}-x`);
  });

  it('US-07 AC5: an untouched password is kept when other fields change', async () => {
    const stored = await copyPassword();
    await details.edit().click();
    await entryForm.username().setValue('changed@example.org');

    await entryForm.saveEntry();

    await expect(details.username()).toHaveText('changed@example.org');
    expect(await copyPassword()).toBe(stored);
  });

  it('US-07 AC6: a cleared password is saved as none', async () => {
    await details.edit().click();
    await entryForm.passwordToggle().click();
    await expect(entryForm.password()).not.toHaveValue('');
    // Delete it as a user does, one character at a time.
    const length = (await entryForm.password().getValue()).length;
    await entryForm.password().click();
    await browser.keys([Key.End, ...Array<string>(length).fill(Key.Backspace)]);
    await expect(entryForm.password()).toHaveValue('');

    await entryForm.saveEntry();

    await expect(details.field('password')).not.toBeExisting();
    expect(savedEntry(entry.id)).toMatchObject({ hasPassword: false });
  });

  it('US-07 AC7: Save applies the changes, updates the modified time, saves and shows the details', async () => {
    await details.edit().click();
    await entryForm.username().setValue('new.name@example.org');
    await entryForm.url().setValue('https://example.net/sign-in');

    await entryForm.saveEntry();

    await expect(details.username()).toHaveText('new.name@example.org');
    await expect(details.url()).toHaveText('https://example.net/sign-in');
    const saved = savedEntry(entry.id)!;
    expect(saved).toMatchObject({
      title: entry.title, username: 'new.name@example.org', url: 'https://example.net/sign-in', created: entry.created,
    });
    expect(Date.parse(saved.modified)).toBeGreaterThan(Date.parse(entry.modified));
    expect(Date.parse(saved.modified)).toBeGreaterThan(Date.now() - 120_000);
    await expect(details.modified()).toHaveText(`Modified ${await fullTime(saved.modified)}`);
  });

  it('US-07 AC8: Save without changes goes back to the details and does not write the file', async () => {
    const path = rememberedVaultPath();
    const before = deviceSha256(path, true);
    await details.edit().click();

    await entryForm.saveEntry();

    await expect(details.title()).toHaveText(entry.title);
    // Saves finish before the details come back; this guards against a delayed write.
    await browser.pause(1000);
    expect(deviceSha256(path, true)).toBe(before);
  });

  it('US-07 AC9: a changed title moves the row to its sorted place', async () => {
    await details.edit().click();
    await entryForm.title().setValue('Aardvark');
    await entryForm.saveEntry();
    await expect(details.title()).toHaveText('Aardvark');

    await closeKeyboard();
    await systemBack();

    const titles = (await entryList.allRows()).map((r) => r.title);
    expect(titles[0]).toBe('Aardvark');
    expect(titles).not.toContain(entry.title);
  });

  it('US-07 AC10: Cancel returns at once when nothing changed, and asks first when something did', async () => {
    await details.edit().click();
    await entryForm.cancel().click();
    await expect(entryForm.root()).not.toBeExisting();
    await expect(details.title()).toHaveText(entry.title);

    await details.edit().click();
    await entryForm.title().setValue('Not kept');
    await entryForm.cancel().click();
    await expect(entryForm.discardDialog()).toBeDisplayed();
    await entryForm.discardConfirm().click();

    await expect(details.title()).toHaveText(entry.title);
    expect(checkVault(pullAppFile(rememberedVaultPath()))).toEqual(checkVault(source));
  });
});
