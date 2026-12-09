// Helpers to fake the Rust side in component tests.
import { mockIPC } from '@tauri-apps/api/mocks';
import type { CommandError, ErrorCode, VaultOverview } from '../lib/api';

export type Handler = (args: Record<string, unknown>) => unknown;

export interface IpcCall {
  cmd: string;
  args: Record<string, unknown>;
}

/** Installs a fake IPC with one handler per command and records every call. */
export function fakeBackend(handlers: Record<string, Handler>, options?: { events?: boolean }): IpcCall[] {
  const calls: IpcCall[] = [];
  mockIPC(
    (cmd, payload) => {
      const args = (payload ?? {}) as Record<string, unknown>;
      calls.push({ cmd, args });
      const handler = handlers[cmd];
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
  groups: [{ id: 'g1', name: 'General', entryCount: 0, isDefault: true }],
  saveState: 'saved',
};
