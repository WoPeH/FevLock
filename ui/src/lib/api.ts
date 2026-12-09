// Typed wrappers over the Rust commands (src-tauri/src/commands.rs).
// The webview never receives a stored password or the key (TD-03).

import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

export type ErrorCode =
  | 'WrongPassword'
  | 'NotAVault'
  | 'NewerVersion'
  | 'UnsupportedSettings'
  | 'VaultNotFound'
  | 'FileExists'
  | 'PasswordTooShort'
  | 'NameRequired'
  | 'NoVaultOpen'
  | 'NoRecovery'
  | 'SaveFailed'
  | 'Internal';

export interface CommandError {
  code: ErrorCode;
  /** Plain-language text from the docs, ready to show. */
  message: string;
}

export type StartupState =
  | { kind: 'welcome' }
  | { kind: 'unlock'; displayName: string; fileName: string }
  | { kind: 'vaultMissing'; displayName: string; path: string; hasRecovery: boolean };

export type Strength = 'Weak' | 'Fair' | 'Strong';

export interface StrengthReport {
  strength: Strength;
  longEnough: boolean;
}

export interface GroupInfo {
  id: string;
  name: string;
  entryCount: number;
  isDefault: boolean;
}

export type SaveState = 'saved' | 'notSaved';

export interface VaultOverview {
  name: string;
  fileName: string;
  entryCount: number;
  groups: GroupInfo[];
  saveState: SaveState;
}

export interface RecoveryOffer {
  /** `newer`: Restore / Discard. `diverged`: Restore anyway / Save as a copy / Discard. */
  kind: 'newer' | 'diverged';
  /** RFC 3339 */
  savedAt: string;
}

export interface UnlockResult {
  overview: VaultOverview;
  recovery: RecoveryOffer | null;
}

export type RecoveryChoice = 'restore' | 'discard' | 'saveAsCopy';

export type LockReason = 'manual' | 'idle';

export const VAULT_LOCKED_EVENT = 'vault-locked';

export function isCommandError(value: unknown): value is CommandError {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as CommandError).code === 'string' &&
    typeof (value as CommandError).message === 'string'
  );
}

export function toCommandError(value: unknown): CommandError {
  if (isCommandError(value)) return value;
  const message = value instanceof Error ? value.message : String(value);
  return { code: 'Internal', message: `Something went wrong: ${message}` };
}

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw toCommandError(error);
  }
}

export const api = {
  startupState: () => call<StartupState>('startup_state'),
  checkStrength: (password: string) => call<StrengthReport>('check_strength', { password }),
  chooseNewVaultPath: (suggestedName: string) =>
    call<string | null>('choose_new_vault_path', { suggestedName }),
  createVault: (args: { name: string; path: string; password: string; overwrite: boolean }) =>
    call<VaultOverview>('create_vault', args),
  unlockVault: (password: string) => call<UnlockResult>('unlock_vault', { password }),
  chooseExistingVault: () => call<StartupState | null>('choose_existing_vault'),
  saveRecoveryCopyAs: () => call<StartupState | null>('save_recovery_copy_as'),
  resolveRecovery: (choice: RecoveryChoice) =>
    call<VaultOverview | null>('resolve_recovery', { choice }),
  vaultOverview: () => call<VaultOverview>('vault_overview'),
  lockVault: () => call<void>('lock_vault'),
  activity: () => call<void>('activity'),
};

export function onVaultLocked(handler: (reason: LockReason) => void): Promise<UnlistenFn> {
  return listen<{ reason: LockReason }>(VAULT_LOCKED_EVENT, (event) =>
    handler(event.payload.reason),
  );
}
