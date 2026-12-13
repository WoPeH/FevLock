// The full-screen details of an entry (US-06, phone layout).
import { byTestId } from '../selectors.ts';

/** The masked password: always 8 dots, whatever its length (US-06 AC 3). */
export const DOTS = '••••••••';

export type DetailField = 'username' | 'password' | 'url' | 'notes';

export const details = {
  root: () => byTestId('entry-detail'),
  avatar: () => byTestId('detail-avatar'),
  title: () => byTestId('detail-title'),
  username: () => byTestId('detail-username'),
  password: () => byTestId('detail-password'),
  reveal: () => byTestId('detail-reveal'),
  url: () => byTestId('detail-url'),
  notes: () => byTestId('detail-notes'),
  group: () => byTestId('detail-group'),
  created: () => byTestId('detail-created'),
  modified: () => byTestId('detail-modified'),
  /** The wrapper of a field; it is not rendered when the field is empty. */
  field: (name: DetailField) => byTestId(`detail-${name}-field`),
  favorite: () => byTestId('detail-favorite'),
  edit: () => byTestId('detail-edit'),
  delete: () => byTestId('detail-delete'),
  back: () => byTestId('detail-back'),
  copyUsername: () => byTestId('detail-copy-username'),
  copyPassword: () => byTestId('detail-copy-password'),
  copyUsernameLarge: () => byTestId('detail-copy-username-large'),
  copyPasswordLarge: () => byTestId('detail-copy-password-large'),

  /** Reveals the password and returns it. */
  async revealPassword(): Promise<string> {
    await this.reveal().click();
    const field = this.password();
    await browser.waitUntil(async () => (await field.getText()) !== DOTS, { timeoutMsg: 'Password was not revealed' });
    return field.getText();
  },
};
