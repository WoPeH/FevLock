# UI test hooks

Stable hooks for UI automation (WebdriverIO, Playwright and similar). Select by `data-testid`;
the ids are part of the app's contract and only change together with this document.
Inputs also have real `<label>`s and errors use `role="alert"`, so role/label queries work too.

Covered so far: US-01 (create), US-02 (unlock), US-03 (lock).

## Screens

Exactly one screen root is shown at a time (during a transition the old one fades out for up to 180 ms).

| `data-testid` | Screen |
|---------------|--------|
| `screen-welcome` | First start, no vault remembered (US-01 AC 1) |
| `screen-create` | Create a new vault (US-01) |
| `screen-unlock` | Unlock the remembered vault (US-02) |
| `screen-vault-missing` | The remembered vault file is gone (US-02 AC 4) |
| `screen-main` | The vault is open (US-14 layout) |

## Welcome

| `data-testid` | Element |
|---------------|---------|
| `welcome-create` | **Create new vault** button |
| `welcome-open` | **Open existing vault** button (opens the system file dialog) |
| `welcome-error` | Error after picking a file, e.g. "This file can't be opened as a FevLock vault" |

## Create vault

| `data-testid` | Element |
|---------------|---------|
| `create-name` | Vault name input (focused on open) |
| `create-path` | Chosen file name, or "No location chosen". The full path is in its `title` attribute |
| `create-choose-location` | **Choose…** button (opens the system save dialog) |
| `create-password` / `create-password-toggle` | Master password input / its eye button |
| `create-confirm` / `create-confirm-toggle` | Repeat password input / its eye button |
| `create-strength` | Strength meter. Attribute `data-strength` = `none` \| `Weak` \| `Fair` \| `Strong` (updates ~150 ms after typing) |
| `create-length-hint` | "At least 8 characters". The password input gets `aria-invalid="true"` when it is too short |
| `create-weak-warning` | Weak-password warning (Create stays enabled) |
| `create-mismatch` | "Passwords don't match" |
| `create-error` | Error from saving, e.g. disk full |
| `create-progress` | "Creating vault…" while the key is derived |
| `create-submit` | **Create** (disabled until the form is valid) |
| `create-cancel` | **Back** (Esc does the same) |
| `create-overwrite-dialog` | "Replace existing file?" dialog (US-01 AC 7) |
| `create-overwrite-confirm` / `create-overwrite-cancel` | Its **Replace** / **Cancel** buttons (Esc = Cancel) |

## Unlock

| `data-testid` | Element |
|---------------|---------|
| `unlock-vault-name` | The vault's name |
| `unlock-password` / `unlock-password-toggle` | Password input (focused on open) / eye button |
| `unlock-submit` | **Unlock** (Enter in the field does the same; disabled while empty or busy) |
| `unlock-progress` | "Unlocking…" while the key is derived (about 1 s) |
| `unlock-error` | "Wrong master password" and the other open errors (US-02 AC 3–7) |
| `unlock-notice` | Error from **Open another vault** |
| `unlock-open-other` | **Open another vault** |
| `unlock-create-new` | **Create new vault** |

After a wrong password, the field's wrapper has the class `shake` for 300 ms, and the field is empty and focused.

## Vault missing

| `data-testid` | Element |
|---------------|---------|
| `missing-path` | The path that was not found |
| `missing-open-other` | **Open another vault** |
| `missing-create-new` | **Create new vault** |
| `missing-save-recovery` | **Save recovery copy as…** (only when a recovery copy exists) |
| `missing-error` | Error from one of the actions |

## Recovery dialog (after unlock, US-02 AC 11)

| `data-testid` | Element |
|---------------|---------|
| `recovery-dialog` | The dialog |
| `recovery-restore` | **Restore** / **Restore anyway** |
| `recovery-discard` | **Discard** |
| `recovery-save-copy` | **Save as a copy** (only when the vault changed since) |
| `recovery-dialog-error` | Error from the chosen action |

## Main view

| `data-testid` | Element |
|---------------|---------|
| `sidebar-all` | *All entries* (active) |
| `sidebar-favorites` | *Favorites* |
| `sidebar-group` | One per group, default group first; attribute `data-group-id` |
| `sidebar-new-entry` | **+ New entry** (disabled until US-05) |
| `sidebar-lock` | **Lock** (Ctrl+L does the same) |
| `list-empty` | "No entries yet" empty state |
| `list-add-entry` | **Add entry** (disabled until US-05) |
| `statusbar-file` | Vault file name |
| `statusbar-count` | "0 entries" / "1 entry" |
| `statusbar-save-state` | "✓ Saved" / "⚠ Not saved"; attribute `data-state` = `saved` \| `notSaved` |

## Keyboard

| Keys | Effect |
|------|--------|
| `Ctrl+L` | Lock (main view) |
| `Esc` | Back on the create screen; Cancel in dialogs |
| `Enter` | Submit the focused form |
| F5, Ctrl+R, Ctrl+P, Ctrl+F, Ctrl+N, Ctrl +/−/0, Ctrl+wheel, right-click | Do nothing (webview defaults are off) |

## Settings that help testing

- **Faster auto-lock (debug builds only):** set `FEVLOCK_IDLE_SECS=10` before starting the app; the vault then locks after 10 s without input instead of 5 min.
- **Devtools (debug builds only):** set `FEVLOCK_DEVTOOLS=1`.
- **Clean start:** delete `%APPDATA%\io.github.wopeh.fevlock\config.json` to get the welcome screen again.
- **Recovery copies** live in `%APPDATA%\io.github.wopeh.fevlock\recovery\<vault id>.fevlock`.
- New vaults use Argon2id with 64 MiB / t=3 / p=4, so creating and unlocking take a moment; wait for the `*-progress` element to disappear.
