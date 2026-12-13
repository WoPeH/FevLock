// Toasts (US-08, US-09): one per kind at a time.
import { byTestId } from '../selectors.ts';

export type ToastKind = 'undo' | 'copy' | 'error' | 'info';

export const toast = {
  of: (kind: ToastKind) => $(`[data-testid="toast"][data-kind="${kind}"]`),
  message: (kind: ToastKind) => $(`[data-testid="toast"][data-kind="${kind}"] [data-testid="toast-message"]`),
  undo: () => byTestId('toast-undo'),
  bar: (kind: ToastKind) => $(`[data-testid="toast"][data-kind="${kind}"] [data-testid="toast-bar"]`),
  dismiss: (kind: ToastKind) => $(`[data-testid="toast"][data-kind="${kind}"] [data-testid="toast-dismiss"]`),
};
