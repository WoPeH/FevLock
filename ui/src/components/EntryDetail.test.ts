import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import EntryDetail from './EntryDetail.svelte';
import { detailOf, fakeBackend, fail, summary } from '../test/ipc';
import type { EntryDetail as Detail } from '../lib/api';

function setup(entry: Detail, handlers = {}) {
  const calls = fakeBackend({ reveal_password: () => 'hunter2', ...handlers });
  const props = {
    entry,
    groupName: 'Work',
    onedit: vi.fn(),
    ondelete: vi.fn(),
    onfavorite: vi.fn(),
    onclose: vi.fn(),
    oncopied: vi.fn(),
    onerror: vi.fn(),
  };
  const result = render(EntryDetail, { props });
  return { calls, props, result, user: userEvent.setup() };
}

const FULL = detailOf(summary(1, { title: 'GitHub' }), { notes: 'Recovery codes in the safe' });

describe('EntryDetail favorite (US-13)', () => {
  it('turns favorite on with a pop (AC 1, AC 2)', async () => {
    const { props, user } = setup(FULL);
    const heart = screen.getByTestId('detail-favorite');
    expect(heart).toHaveAttribute('aria-pressed', 'false');
    const animate = vi.spyOn(Element.prototype, 'animate');
    await user.click(heart);
    expect(props.onfavorite).toHaveBeenCalledWith(true);
    expect(animate.mock.contexts[0]).toBe(heart.querySelector('svg'));
    expect((animate.mock.calls[0][0] as Keyframe[])[1].transform).toBe('scale(1.35)');
  });

  it('turns favorite off without a pop', async () => {
    const { props, user } = setup({ ...FULL, favorite: true });
    const heart = screen.getByTestId('detail-favorite');
    expect(heart).toHaveAttribute('aria-pressed', 'true');
    expect(heart).toHaveAccessibleName('Remove from favorites');
    const animate = vi.spyOn(Element.prototype, 'animate');
    await user.click(heart);
    expect(props.onfavorite).toHaveBeenCalledWith(false);
    expect(animate).not.toHaveBeenCalled();
  });
});

describe('EntryDetail (US-06)', () => {
  afterEach(() => vi.useRealTimers());

  it('shows every filled field (AC 2)', () => {
    setup(FULL);
    expect(screen.getByTestId('detail-title')).toHaveTextContent('GitHub');
    expect(screen.getByTestId('detail-username')).toHaveTextContent('user1@mail.com');
    expect(screen.getByTestId('detail-url')).toHaveTextContent('https://example.com/login');
    expect(screen.getByTestId('detail-notes')).toHaveTextContent('Recovery codes in the safe');
    expect(screen.getByTestId('detail-group')).toHaveTextContent('Work');
    expect(screen.getByTestId('detail-created')).toHaveTextContent('2 Jan 2026');
  });

  it('hides empty fields', () => {
    setup(detailOf(summary(1, { username: '' }), { url: '', notes: '', hasPassword: false }));
    for (const id of ['username', 'password', 'url', 'notes']) {
      expect(screen.queryByTestId(`detail-${id}-field`)).not.toBeInTheDocument();
    }
  });

  it('hides the password behind a fixed number of dots (AC 3)', () => {
    setup(FULL);
    expect(screen.getByTestId('detail-password')).toHaveTextContent(/^••••••••$/);
  });

  it('asks Rust for the password only when the eye is clicked (AC 4)', async () => {
    const { calls, user } = setup(FULL);
    expect(calls.some((c) => c.cmd === 'reveal_password')).toBe(false);
    await user.click(screen.getByTestId('detail-reveal'));
    expect(await screen.findByText('hunter2')).toBeVisible();
    expect(calls.find((c) => c.cmd === 'reveal_password')?.args).toEqual({ id: 'e0001' });
    await user.click(screen.getByTestId('detail-reveal'));
    expect(screen.getByTestId('detail-password')).toHaveTextContent(/^••••••••$/);
  });

  it('forgets a revealed password when the panel shows another entry', async () => {
    const { result, user } = setup(FULL);
    await user.click(screen.getByTestId('detail-reveal'));
    await screen.findByText('hunter2');
    result.unmount();
    setup(detailOf(summary(2)));
    expect(screen.queryByText('hunter2')).not.toBeInTheDocument();
  });

  it('opens the website through Rust (AC 5)', async () => {
    const { calls, user } = setup(FULL);
    await user.click(screen.getByTestId('detail-url'));
    expect(calls.find((c) => c.cmd === 'open_entry_url')?.args).toEqual({ id: 'e0001' });
  });

  it('copies and shows a checkmark for about a second (US-09 AC 4)', async () => {
    const { calls, props, user } = setup(FULL);
    await user.click(screen.getByTestId('detail-copy-password'));
    expect(calls.find((c) => c.cmd === 'copy_password')?.args).toEqual({ id: 'e0001' });
    const button = screen.getByTestId('detail-copy-password');
    expect(button).toHaveAttribute('data-copied', 'true');
    expect(props.oncopied).toHaveBeenCalledWith('password');
    await waitFor(() => expect(button).toHaveAttribute('data-copied', 'false'), { timeout: 1500 });
  });

  it('reports a copy error', async () => {
    const { props, user } = setup(FULL, { copy_username: fail('ClipboardFailed', 'Could not copy') });
    await user.click(screen.getByTestId('detail-copy-username'));
    await waitFor(() => expect(props.onerror).toHaveBeenCalledWith('Could not copy'));
    expect(screen.getByTestId('detail-copy-username')).toHaveAttribute('data-copied', 'false');
  });

  it('has Edit, Delete and Close in the header (AC 6, AC 7)', async () => {
    const { props, user } = setup(FULL);
    await user.click(screen.getByTestId('detail-edit'));
    await user.click(screen.getByTestId('detail-delete'));
    await user.click(screen.getByTestId('detail-close'));
    expect(props.onedit).toHaveBeenCalledOnce();
    expect(props.ondelete).toHaveBeenCalledOnce();
    expect(props.onclose).toHaveBeenCalledOnce();
  });
});
