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
  | 'UnsavedChanges'
  | 'EntryNotFound'
  | 'GroupNotFound'
  | 'TitleRequired'
  | 'GroupNameEmpty'
  | 'GroupNameTooLong'
  | 'GroupNameTaken'
  | 'CannotDeleteDefaultGroup'
  | 'NothingToCopy'
  | 'ClipboardFailed'
  | 'InvalidUrl'
  | 'InvalidOptions'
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

/** A vault in app storage, for "Vaults on this phone" (Android, US-18 AC 2). */
export interface PhoneVault {
  /** The file's name in app storage: what `choosePhoneVault` takes. */
  fileName: string;
  /** The file name without `.fevlock`. */
  displayName: string;
  /** When the file was last changed (RFC 3339). */
  changedAt: string;
}

export type Strength = 'Weak' | 'Fair' | 'Strong';

/** Spike S1: Argon2 timings on this device (`kdf_benchmark`). */
export interface KdfBenchmark {
  cpuThreads: number;
  timings: { memoryMib: number; iterations: number; parallelism: number; millis: number }[];
}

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

/** Why the last save failed (US-17). */
export interface SaveProblem {
  /** `missing`: AC 5. `conflict`: AC 6. `io`: AC 1. */
  kind: 'missing' | 'conflict' | 'io';
  message: string;
  /** For `missing`: Save it here again can write the old address. When it can't (a picker
   *  file on Android 10 and later), the banner offers Save it again… (US-18 AC 10, 11). */
  canSaveHere: boolean;
}

export interface VaultOverview {
  name: string;
  fileName: string;
  entryCount: number;
  /** The count next to *Favorites* (US-13). */
  favoriteCount: number;
  groups: GroupInfo[];
  saveState: SaveState;
  saveProblem: SaveProblem | null;
  /** Android: show "This vault is stored only on this phone" (US-16 AC 13). */
  storedOnlyHere?: boolean;
}

/** A list row (US-04). Never contains a password (TD-03). */
export interface EntrySummary {
  id: string;
  groupId: string;
  title: string;
  username: string;
  domain: string;
  favorite: boolean;
  /** RFC 3339 */
  modified: string;
}

/** A highlighted span `[start, end)` in UTF-16 code units, so `slice` works on it. */
export interface Range16 {
  start: number;
  end: number;
}

/** A search result (US-11): a list row plus where the query matched. */
export interface SearchHit extends EntrySummary {
  titleRanges: Range16[];
  usernameRanges: Range16[];
}

/** The details panel (US-06). The password itself only comes from `revealPassword`. */
export interface EntryDetail extends EntrySummary {
  url: string;
  notes: string;
  /** RFC 3339 */
  created: string;
  hasPassword: boolean;
}

export type View = { kind: 'all' } | { kind: 'favorites' } | { kind: 'group'; id: string };

/** The password field of the form (US-07, TD-03). */
export type PasswordInput = { kind: 'unchanged' } | { kind: 'set'; value: string };

export interface EntryInput {
  /** `null`: the default group. */
  groupId: string | null;
  title: string;
  username: string;
  password: PasswordInput;
  url: string;
  notes: string;
}

export interface ChangeResult {
  overview: VaultOverview;
  /** The new id after `addEntry`, `undoDelete` and `addGroup`. */
  id: string | null;
}

export interface GeneratorOptions {
  length: number;
  upper: boolean;
  lower: boolean;
  digits: boolean;
  symbols: boolean;
}

/** US-10 AC 2 */
export const GENERATOR_DEFAULTS: GeneratorOptions = {
  length: 20,
  upper: true,
  lower: true,
  digits: true,
  symbols: true,
};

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

export type LockReason = 'manual' | 'idle' | 'external' | 'background';

export const VAULT_LOCKED_EVENT = 'vault-locked';
export const CLOSE_BLOCKED_EVENT = 'close-blocked';
export const CLIPBOARD_CLEARED_EVENT = 'clipboard-cleared';
/** Phone: the back gesture while a layer is open, a DOM event on `window` sent by MainActivity. */
export const BACK_EVENT = 'fevlock-back';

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
  kdfBenchmark: () => call<KdfBenchmark>('kdf_benchmark'),
  checkStrength: (password: string) => call<StrengthReport>('check_strength', { password }),
  chooseNewVaultPath: (suggestedName: string) =>
    call<string | null>('choose_new_vault_path', { suggestedName }),
  /** `path: null` stores the vault in app-private storage (Android, US-16 AC 10). */
  createVault: (args: { name: string; path: string | null; password: string; overwrite: boolean }) =>
    call<VaultOverview>('create_vault', args),
  unlockVault: (password: string) => call<UnlockResult>('unlock_vault', { password }),
  chooseExistingVault: () => call<StartupState | null>('choose_existing_vault'),
  /** Android: the vaults in app storage other than the remembered one, newest first (US-18). */
  phoneVaults: () => call<PhoneVault[]>('phone_vaults'),
  choosePhoneVault: (fileName: string) => call<StartupState>('choose_phone_vault', { fileName }),
  saveRecoveryCopyAs: () => call<StartupState | null>('save_recovery_copy_as'),
  resolveRecovery: (choice: RecoveryChoice) =>
    call<VaultOverview | null>('resolve_recovery', { choice }),
  vaultOverview: () => call<VaultOverview>('vault_overview'),
  /** Rejects with `UnsavedChanges` when `force` is false and the state is "Not saved". */
  lockVault: (force = false) => call<void>('lock_vault', { force }),
  closeApp: () => call<void>('close_app'),
  activity: () => call<void>('activity'),

  listEntries: (view: View) => call<EntrySummary[]>('list_entries', { view }),
  /** All entries, whatever the view (US-11). An empty query returns nothing. */
  searchEntries: (query: string) => call<SearchHit[]>('search_entries', { query }),
  entryDetail: (id: string) => call<EntryDetail>('entry_detail', { id }),
  revealPassword: (id: string) => call<string>('reveal_password', { id }),
  addEntry: (entry: EntryInput) => call<ChangeResult>('add_entry', { entry }),
  updateEntry: (id: string, entry: EntryInput) => call<ChangeResult>('update_entry', { id, entry }),
  deleteEntry: (id: string) => call<ChangeResult>('delete_entry', { id }),
  undoDelete: (id: string) => call<ChangeResult>('undo_delete', { id }),
  /** US-12. Returns the new group's id in `id`. Rust checks the name rules (TD-04). */
  addGroup: (name: string) => call<ChangeResult>('add_group', { name }),
  renameGroup: (id: string, name: string) => call<ChangeResult>('rename_group', { id, name }),
  /** Dragging a row onto a group (US-12 AC 9). */
  moveEntry: (id: string, groupId: string) => call<ChangeResult>('move_entry', { id, groupId }),
  /** Its entries move to the default group. */
  deleteGroup: (id: string) => call<ChangeResult>('delete_group', { id }),
  /** The wanted state, not a toggle (US-13). Saved at once. */
  setFavorite: (id: string, favorite: boolean) => call<ChangeResult>('set_favorite', { id, favorite }),

  copyUsername: (id: string) => call<void>('copy_username', { id }),
  copyPassword: (id: string) => call<void>('copy_password', { id }),
  openEntryUrl: (id: string) => call<void>('open_entry_url', { id }),
  generatePassword: (options: GeneratorOptions) => call<string>('generate_password', { options }),

  retrySave: () => call<VaultOverview>('retry_save'),
  /** "Save it here again" and "Overwrite with my version". */
  forceSave: () => call<VaultOverview>('force_save'),
  /** "Save it again…" (US-18 AC 11): the "create file" picker; `null` when cancelled. */
  saveAgainAs: () => call<VaultOverview | null>('save_again_as'),
  /** `null`: the file dialog was cancelled. */
  saveCopyAs: () => call<VaultOverview | null>('save_copy_as'),
  /** Android "Save a copy…" (US-16 AC 12): a backup; the open vault stays. `null`: cancelled. */
  saveBackupCopy: () => call<VaultOverview | null>('save_backup_copy'),
  dismissStoredOnlyHere: () => call<VaultOverview>('dismiss_stored_only_here'),
  /** Phone: whether a layer is open that the back gesture should close (US-16 AC 3). */
  setBackLayers: (open: boolean) => call<void>('set_back_layers', { open }),
  checkExternalChange: () => call<boolean>('check_external_change'),
  /** `null`: the new file could not be read, so the vault was locked. */
  reloadVault: () => call<VaultOverview | null>('reload_vault'),
};

export function onVaultLocked(handler: (reason: LockReason) => void): Promise<UnlistenFn> {
  return listen<{ reason: LockReason }>(VAULT_LOCKED_EVENT, (event) =>
    handler(event.payload.reason),
  );
}

export function onCloseBlocked(handler: () => void): Promise<UnlistenFn> {
  return listen(CLOSE_BLOCKED_EVENT, () => handler());
}

export function onClipboardCleared(handler: () => void): Promise<UnlistenFn> {
  return listen(CLIPBOARD_CLEARED_EVENT, () => handler());
}

/**
 * Subscribes to a Tauri event from a component and returns a cleanup function that
 * also works when the component is gone before `listen` resolved.
 */
export function subscribe(start: Promise<UnlistenFn>): () => void {
  let unlisten: UnlistenFn | undefined;
  let disposed = false;
  void start.then((fn) => {
    if (disposed) fn();
    else unlisten = fn;
  });
  return () => {
    disposed = true;
    unlisten?.();
  };
}
