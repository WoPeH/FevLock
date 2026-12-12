// UI elements are found by data-testid (docs/ui-test-hooks.md), never by text or CSS classes.
export const byTestId = (id: string) => $(`[data-testid="${id}"]`);
export const allByTestId = (id: string) => $$(`[data-testid="${id}"]`);
