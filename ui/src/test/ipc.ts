// Helpers to fake the Rust side in component tests.
import { mockIPC } from '@tauri-apps/api/mocks';
import type { CommandError, EntryDetail, EntrySummary, ErrorCode, VaultOverview } from '../lib/api';

export type Handler = (args: Record<string, unknown>) => unknown;

export interface IpcCall {
  cmd: string;
  args: Record<string, unknown>;
}

/** Answers for commands a test does not care about: an empty vault. */
const DEFAULTS: Record<string, Handler> = {
  list_entries: () => [],
  check_external_change: () => false,
};

/** Installs a fake IPC with one handler per command and records every call. */
export function fakeBackend(handlers: Record<string, Handler>, options?: { events?: boolean }): IpcCall[] {
  const calls: IpcCall[] = [];
  mockIPC(
    (cmd, payload) => {
      const args = (payload ?? {}) as Record<string, unknown>;
      calls.push({ cmd, args });
      const handler = handlers[cmd] ?? DEFAULTS[cmd];
      if (handler) return handler(args);
      // Unknown commands such as `activity` succeed with nothing.
      return undefined;
    },
    { shouldMockEvents: options?.events ?? false },
  );
  return calls;
}

export function commandError(code: ErrorCode, message: string): CommandError {
  return { code, message };
}

/** A handler that rejects like a Rust `Err(CommandError)`. */
export function fail(code: ErrorCode, message: string): Handler {
  return () => Promise.reject(commandError(code, message));
}

export const OVERVIEW: VaultOverview = {
  name: 'Personal',
  fileName: 'Personal.fevlock',
  entryCount: 0,
  favoriteCount: 0,
  groups: [{ id: 'g1', name: 'General', entryCount: 0, isDefault: true }],
  saveState: 'saved',
  saveProblem: null,
};

/** A list row; `i` makes the id and title unique and keeps them in A–Z order. */
export function summary(i: number, overrides: Partial<EntrySummary> = {}): EntrySummary {
  const n = String(i).padStart(4, '0');
  return {
    id: `e${n}`,
    groupId: 'g1',
    title: `Entry ${n}`,
    username: `user${i}@mail.com`,
    domain: 'example.com',
    favorite: false,
    modified: new Date(Date.now() - 3 * 86_400_000).toISOString(),
    ...overrides,
  };
}

export function detailOf(s: EntrySummary, overrides: Partial<EntryDetail> = {}): EntryDetail {
  return {
    ...s,
    url: `https://${s.domain}/login`,
    notes: '',
    created: '2026-01-02T10:00:00Z',
    hasPassword: true,
    ...overrides,
  };
}
