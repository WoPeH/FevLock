export interface DialogAction<V extends string> {
  value: V;
  label: string;
  variant?: 'primary' | 'secondary' | 'ghost';
  testid: string;
  /** The action chosen with Esc. */
  cancel?: boolean;
}
