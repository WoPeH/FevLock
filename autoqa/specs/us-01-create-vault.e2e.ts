import { startFresh } from '../support/app.ts';
import { toWebview } from '../support/contexts.ts';
import { welcome } from '../support/screens/index.ts';

describe('US-01 Create a new vault', () => {
  beforeEach(async () => {
    await startFresh();
    await toWebview();
  });

  it('US-01 AC1: first start shows the welcome screen', async () => {
    await expect(welcome.root()).toBeDisplayed();
    await expect(welcome.createButton()).toHaveText('Create new vault');
    await expect(welcome.openButton()).toHaveText('Open existing vault');
  });
});
