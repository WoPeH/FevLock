// First start (US-01 AC 1).
import { byTestId } from '../selectors.ts';

export const welcome = {
  root: () => byTestId('screen-welcome'),
  createButton: () => byTestId('welcome-create'),
  openButton: () => byTestId('welcome-open'),
  error: () => byTestId('welcome-error'),
};
