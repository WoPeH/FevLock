// "Vaults on this phone" (Android, US-18 AC 1–8).
import { byTestId } from '../selectors.ts';

export const phoneVaults = {
  root: () => byTestId('screen-phone-vaults'),
  title: () => $('[data-testid="screen-phone-vaults"] h1'),
  row: (fileName: string) => $(`[data-testid="phone-vault-row"][data-file-name="${fileName}"]`),
  browse: () => byTestId('phone-vaults-browse'),
  cancel: () => byTestId('phone-vaults-cancel'),
  error: () => byTestId('phone-vaults-error'),

  /** Each row's name and "last changed" text, top to bottom. */
  async shown(): Promise<{ name: string; changed: string }[]> {
    return browser.execute(() =>
      [...document.querySelectorAll('[data-testid="phone-vault-row"]')].map((row) => ({
        name: row.querySelector('[data-testid="phone-vault-name"]')?.textContent ?? '',
        changed: row.querySelector('[data-testid="phone-vault-changed"]')?.textContent ?? '',
      })),
    );
  },
};
