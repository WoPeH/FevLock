import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import SaveBanner from './SaveBanner.svelte';
import type { SaveProblem } from '../lib/api';

function setup(problem: SaveProblem | null, externalChange = false) {
  const props = {
    problem,
    externalChange,
    onretry: vi.fn(),
    onforcesave: vi.fn(),
    onsaveagain: vi.fn(),
    onsavecopy: vi.fn(),
    onresolve: vi.fn(),
    onreload: vi.fn(),
    ondismissexternal: vi.fn(),
  };
  render(SaveBanner, { props });
  return { props, user: userEvent.setup() };
}

const ids = () => screen.queryAllByRole('button').map((b) => b.dataset.testid);

describe('SaveBanner (US-17)', () => {
  it('write error: the reason, Retry and Save a copy as… (AC 1)', async () => {
    const { props, user } = setup({ kind: 'io', message: 'The vault could not be saved: the disk is full', canSaveHere: true });
    expect(screen.getByTestId('save-banner-message')).toHaveTextContent('the disk is full');
    expect(ids()).toEqual(['save-banner-retry', 'save-banner-save-copy']);
    await user.click(screen.getByTestId('save-banner-retry'));
    await user.click(screen.getByTestId('save-banner-save-copy'));
    expect(props.onretry).toHaveBeenCalledOnce();
    expect(props.onsavecopy).toHaveBeenCalledOnce();
  });

  it('missing file: Save it here again and Save a copy as… (AC 5)', async () => {
    const { props, user } = setup({ kind: 'missing', message: 'The vault file was moved or deleted', canSaveHere: true });
    expect(ids()).toEqual(['save-banner-save-here', 'save-banner-save-copy']);
    expect(screen.getByTestId('save-banner-save-here')).toHaveTextContent('Save it here again');
    await user.click(screen.getByTestId('save-banner-save-here'));
    expect(props.onforcesave).toHaveBeenCalledOnce();
  });

  it('missing picker file FevLock can no longer write: Save it again… instead (US-18 AC 11)', async () => {
    const { props, user } = setup({ kind: 'missing', message: 'The vault file was moved or deleted', canSaveHere: false });
    expect(ids()).toEqual(['save-banner-save-again', 'save-banner-save-copy']);
    expect(screen.getByTestId('save-banner-save-again')).toHaveTextContent('Save it again…');
    await user.click(screen.getByTestId('save-banner-save-again'));
    expect(props.onsaveagain).toHaveBeenCalledOnce();
    expect(props.onforcesave).not.toHaveBeenCalled();
  });

  it('conflict: Resolve… opens the dialog (AC 6)', async () => {
    const { props, user } = setup({ kind: 'conflict', message: 'This vault was changed outside FevLock', canSaveHere: true });
    expect(ids()).toEqual(['save-banner-resolve']);
    await user.click(screen.getByTestId('save-banner-resolve'));
    expect(props.onresolve).toHaveBeenCalledOnce();
  });

  it('outside change with nothing unsaved: Reload (AC 7)', async () => {
    const { props, user } = setup(null, true);
    expect(screen.getByTestId('external-change-banner')).toHaveTextContent('Vault changed outside FevLock');
    await user.click(screen.getByTestId('external-change-reload'));
    await user.click(screen.getByTestId('external-change-dismiss'));
    expect(props.onreload).toHaveBeenCalledOnce();
    expect(props.ondismissexternal).toHaveBeenCalledOnce();
  });

  it('shows nothing when all is well', () => {
    setup(null);
    expect(screen.queryByTestId('save-banner')).not.toBeInTheDocument();
    expect(screen.queryByTestId('external-change-banner')).not.toBeInTheDocument();
  });
});
