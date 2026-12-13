// The menu of a row or a group (US-08 AC 1, US-12 AC 4): a bottom sheet after a long-press.
import { byTestId } from '../selectors.ts';

export const contextMenu = {
  root: () => byTestId('context-menu'),
  title: () => byTestId('context-menu-title'),
  copyUsername: () => byTestId('menu-copy-username'),
  copyPassword: () => byTestId('menu-copy-password'),
  favorite: () => byTestId('menu-favorite'),
  edit: () => byTestId('menu-edit'),
  delete: () => byTestId('menu-delete'),
  renameGroup: () => byTestId('menu-rename-group'),
  deleteGroup: () => byTestId('menu-delete-group'),
};
