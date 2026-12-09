import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import EntryForm from './EntryForm.svelte';
import { detailOf, fakeBackend, summary } from '../test/ipc';
import type { EntryDetail, GroupInfo } from '../lib/api';

const GROUPS: GroupInfo[] = [
  { id: 'g1', name: 'General', entryCount: 1, isDefault: true },
  { id: 'g2', name: 'Work', entryCount: 0, isDefault: false },
];
const ENTRY = detailOf(summary(1, { title: 'GitHub' }), { notes: 'note' });

function setup(mode: 'add' | 'edit', entry: EntryDetail | null = null, initialGroupId = 'g1') {
  const calls = fakeBackend({
    reveal_password: () => 'hunter2',
    generate_password: () => 'Gen3rated!Pass',
  });
  const props = { mode, entry, groups: GROUPS, initialGroupId, onsave: vi.fn(), oncancel: vi.fn() };
  const result = render(EntryForm, { props });
  return { calls, props, result, user: userEvent.setup() };
}

const save = () => screen.getByTestId('form-save');
const lastSave = (props: { onsave: ReturnType<typeof vi.fn> }) => props.onsave.mock.lastCall;

describe('EntryForm: add (US-05)', () => {
  it('opens empty with focus on Title, in the chosen group (AC 1)', () => {
    setup('add', null, 'g2');
    expect(screen.getByTestId('form-title')).toHaveFocus();
    expect(screen.getByTestId('form-title')).toHaveValue('');
    expect(screen.getByTestId('form-group')).toHaveValue('g2');
    expect(screen.queryByTestId('form-password-hint')).not.toBeInTheDocument();
  });

  it('disables Save until there is a title (AC 2)', async () => {
    const { user } = setup('add');
    expect(save()).toBeDisabled();
    await user.type(screen.getByTestId('form-title'), '   ');
    expect(save()).toBeDisabled();
    await user.type(screen.getByTestId('form-title'), 'GitHub');
    expect(save()).toBeEnabled();
  });

  it('sends every field', async () => {
    const { props, user } = setup('add');
    await user.type(screen.getByTestId('form-title'), 'GitHub');
    await user.type(screen.getByTestId('form-username'), 'me@mail.com');
    await user.type(screen.getByTestId('form-password'), 's3cret');
    await user.type(screen.getByTestId('form-url'), 'github.com');
    await user.type(screen.getByTestId('form-notes'), 'line 1{Enter}line 2');
    await user.selectOptions(screen.getByTestId('form-group'), 'g2');
    await user.click(save());
    expect(lastSave(props)).toEqual([
      {
        groupId: 'g2',
        title: 'GitHub',
        username: 'me@mail.com',
        password: { kind: 'set', value: 's3cret' },
        url: 'github.com',
        notes: 'line 1\nline 2',
      },
      true,
    ]);
  });

  it('fills the password from the generator (AC 3, US-10 AC 5)', async () => {
    const { props, user } = setup('add');
    await user.type(screen.getByTestId('form-title'), 'X');
    await user.click(screen.getByTestId('form-generate'));
    await waitFor(() => expect(screen.getByTestId('generator-use')).toBeEnabled());
    await user.click(screen.getByTestId('generator-use'));
    expect(screen.queryByTestId('generator')).not.toBeInTheDocument();
    const field = screen.getByTestId('form-password');
    expect(field).toHaveValue('Gen3rated!Pass');
    expect(field).toHaveAttribute('type', 'text');
    await user.click(save());
    expect(lastSave(props)?.[0].password).toEqual({ kind: 'set', value: 'Gen3rated!Pass' });
  });

  it('closes an empty form without asking (AC 5)', async () => {
    const { props, user } = setup('add');
    await user.click(screen.getByTestId('form-cancel'));
    expect(props.oncancel).toHaveBeenCalledOnce();
  });

  it('asks before discarding typed text (AC 5)', async () => {
    const { props, user } = setup('add');
    await user.type(screen.getByTestId('form-title'), 'Half done');
    await user.click(screen.getByTestId('form-cancel'));
    expect(screen.getByTestId('form-discard-dialog')).toBeVisible();
    await user.click(screen.getByTestId('form-discard-cancel'));
    expect(props.oncancel).not.toHaveBeenCalled();
    expect(screen.getByTestId('form-title')).toHaveValue('Half done');
    await user.click(screen.getByTestId('form-cancel'));
    await user.click(screen.getByTestId('form-discard-confirm'));
    expect(props.oncancel).toHaveBeenCalledOnce();
  });

  it('closes the generator first when cancel is requested (Esc)', async () => {
    const { props, result, user } = setup('add');
    await user.click(screen.getByTestId('form-generate'));
    expect(screen.getByTestId('generator')).toBeVisible();
    (result.component as unknown as { requestCancel(): void }).requestCancel();
    await waitFor(() => expect(screen.queryByTestId('generator')).not.toBeInTheDocument());
    expect(props.oncancel).not.toHaveBeenCalled();
  });
});

describe('EntryForm: edit (US-07)', () => {
  it('is filled in except the password, which is "Unchanged" (AC 1, AC 2)', () => {
    const { calls } = setup('edit', ENTRY);
    expect(screen.getByTestId('form-title')).toHaveValue('GitHub');
    expect(screen.getByTestId('form-username')).toHaveValue('user1@mail.com');
    expect(screen.getByTestId('form-url')).toHaveValue('https://example.com/login');
    expect(screen.getByTestId('form-notes')).toHaveValue('note');
    const password = screen.getByTestId('form-password');
    expect(password).toHaveValue('');
    expect(password).toHaveAttribute('data-state', 'unchanged');
    expect(screen.getByTestId('form-password-hint')).toHaveTextContent('Unchanged');
    expect(calls.some((c) => c.cmd === 'reveal_password')).toBe(false);
  });

  it('sends "unchanged" when the password was not touched (AC 5)', async () => {
    const { props, user } = setup('edit', ENTRY);
    await user.type(screen.getByTestId('form-title'), ' (work)');
    await user.click(save());
    expect(lastSave(props)).toEqual([
      expect.objectContaining({ title: 'GitHub (work)', password: { kind: 'unchanged' }, groupId: 'g1' }),
      true,
    ]);
  });

  it('sends a typed password (AC 3)', async () => {
    const { props, user } = setup('edit', ENTRY);
    await user.type(screen.getByTestId('form-password'), 'new one');
    expect(screen.getByTestId('form-password')).toHaveAttribute('data-state', 'set');
    expect(screen.queryByTestId('form-password-hint')).not.toBeInTheDocument();
    await user.click(save());
    expect(lastSave(props)?.[0].password).toEqual({ kind: 'set', value: 'new one' });
  });

  it('reveals the stored password from Rust into an editable field (AC 4)', async () => {
    const { calls, user } = setup('edit', ENTRY);
    await user.click(screen.getByTestId('form-password-toggle'));
    const field = screen.getByTestId('form-password');
    await waitFor(() => expect(field).toHaveValue('hunter2'));
    expect(field).toHaveAttribute('type', 'text');
    expect(field).toHaveAttribute('data-state', 'set');
    expect(calls.find((c) => c.cmd === 'reveal_password')?.args).toEqual({ id: 'e0001' });
  });

  it('sends an empty password after clearing a revealed field (AC 6)', async () => {
    const { props, user } = setup('edit', ENTRY);
    await user.click(screen.getByTestId('form-password-toggle'));
    await waitFor(() => expect(screen.getByTestId('form-password')).toHaveValue('hunter2'));
    await user.clear(screen.getByTestId('form-password'));
    await user.click(save());
    expect(lastSave(props)).toEqual([expect.objectContaining({ password: { kind: 'set', value: '' } }), true]);
  });

  it('reports "nothing changed" so the vault is not written (AC 8)', async () => {
    const { props, user } = setup('edit', ENTRY);
    await user.click(screen.getByTestId('form-password-toggle'));
    await waitFor(() => expect(screen.getByTestId('form-password')).toHaveValue('hunter2'));
    await user.click(save());
    expect(lastSave(props)?.[1]).toBe(false);
  });

  it('closes without asking when nothing changed, asks otherwise (AC 10)', async () => {
    const { props, user } = setup('edit', ENTRY);
    await user.click(screen.getByTestId('form-cancel'));
    expect(props.oncancel).toHaveBeenCalledOnce();
    await user.selectOptions(screen.getByTestId('form-group'), 'g2');
    await user.click(screen.getByTestId('form-cancel'));
    expect(screen.getByTestId('form-discard-dialog')).toBeVisible();
  });

  it('keeps the title rule (AC 11)', async () => {
    const { user } = setup('edit', ENTRY);
    await user.clear(screen.getByTestId('form-title'));
    expect(save()).toBeDisabled();
  });

  it('starts with an editable field for an entry without a password', () => {
    setup('edit', detailOf(summary(2), { hasPassword: false }));
    expect(screen.getByTestId('form-password')).toHaveAttribute('data-state', 'set');
    expect(screen.queryByTestId('form-password-hint')).not.toBeInTheDocument();
  });
});
