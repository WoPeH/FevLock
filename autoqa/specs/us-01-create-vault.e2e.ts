import { startFresh } from '../support/app.ts';
import { toWebview } from '../support/contexts.ts';
import { byTestId } from '../support/selectors.ts';

describe('US-01 Create a new vault', () => {
  beforeEach(async () => {
    await startFresh();
    await toWebview();
  });

  it('US-01 AC1: first start shows the welcome screen', async () => {
    await expect(byTestId('screen-welcome')).toBeDisplayed();
    await expect(byTestId('welcome-create')).toHaveText('Create new vault');
    await expect(byTestId('welcome-open')).toHaveText('Open existing vault');
  });
});
