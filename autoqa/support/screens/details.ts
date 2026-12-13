// The full-screen details of an entry (US-06, phone layout).
import { byTestId } from '../selectors.ts';

export const details = {
  root: () => byTestId('entry-detail'),
  title: () => byTestId('detail-title'),
  username: () => byTestId('detail-username'),
  password: () => byTestId('detail-password'),
  reveal: () => byTestId('detail-reveal'),
  url: () => byTestId('detail-url'),
  notes: () => byTestId('detail-notes'),
  favorite: () => byTestId('detail-favorite'),
  edit: () => byTestId('detail-edit'),
  delete: () => byTestId('detail-delete'),
  back: () => byTestId('detail-back'),
  copyUsernameLarge: () => byTestId('detail-copy-username-large'),
  copyPasswordLarge: () => byTestId('detail-copy-password-large'),

  /** Reveals the password and returns it. */
  async revealPassword(): Promise<string> {
    await this.reveal().click();
    const field = this.password();
    await browser.waitUntil(async () => !/^•+$/.test(await field.getText()), { timeoutMsg: 'Password was not revealed' });
    return field.getText();
  },
};
