# FevLock — MVP User Stories

FevLock is a cross-platform (desktop + Android) password manager written in Rust.
Its features follow KeePass: one local, encrypted vault file opened with a master password.
It differs from KeePass in its interface, which is plain and modern, with quick, smooth animations
(visual reference: the "mewsic" music player, which has a dark sidebar, a clean list and a side panel).

> FevLock is a learning project for test automation (see the [main README](../../README.md)).
> Don't use it for real passwords: its security has not been reviewed.

## Platforms

- **Desktop:** Windows, macOS, Linux
- **Mobile:** **Android only** (Android 9 / API 28 or newer, with Android System WebView 105 or newer, see TD-04). Wherever a story says "mobile", it means Android.
- iOS is out of scope.

## MVP scope

One vault, a local file, a master password, entries sorted into groups, search, favorites,
a password generator and copy to clipboard. **There is no settings screen.** Fixed defaults are used instead (see below).

## How to read a story

Each story file has:

- **The user story:** who wants what, and why ("As a user, I want to …, so that …").
- **Acceptance criteria:** numbered rules written as **Given** (the starting situation),
  **When** (the action) and **Then** (the expected result), so each one can be tested.
  "US-08 AC3" means rule 3 of story US-08; the tests are named the same way.
- **UI notes** and what is **out of scope**.

**Priority:** Must is needed for the first version; Should is wanted but could wait. The
**MVP** (minimum viable product) is the smallest version of the app that is worth using.
More terms: [glossary](../glossary.md).

## Stories

| ID | Story | Priority |
|----|-------|----------|
| [US-01](US-01-create-vault.md) | Create a new vault | Must |
| [US-02](US-02-unlock-vault.md) | Unlock a vault | Must |
| [US-03](US-03-lock-vault.md) | Lock the vault (manual + auto) | Must |
| [US-04](US-04-browse-entries.md) | Browse entries | Must |
| [US-05](US-05-add-entry.md) | Add an entry | Must |
| [US-06](US-06-view-entry.md) | View entry details | Must |
| [US-07](US-07-edit-entry.md) | Edit an entry | Must |
| [US-08](US-08-delete-entry.md) | Delete an entry (with undo) | Must |
| [US-09](US-09-copy-to-clipboard.md) | Copy username / password | Must |
| [US-10](US-10-generate-password.md) | Generate a password | Must |
| [US-11](US-11-search-entries.md) | Search entries | Must |
| [US-12](US-12-groups.md) | Organize entries into groups | Must |
| [US-13](US-13-favorites.md) | Mark favorites | Should |
| [US-14](US-14-look-and-layout.md) | Look and layout (desktop) | Must |
| [US-15](US-15-animations-and-performance.md) | Animations and performance | Must |
| [US-16](US-16-android-layout.md) | Android layout | Must |
| [US-17](US-17-save-errors.md) | Handle save problems | Must |
| [US-18](US-18-android-vault-access.md) | Get back to a vault on Android | Must |

## Suggested build order

0. **Spikes S1–S4** from [technical-decisions.md](../technical-decisions.md#spikes--early-experiments): short experiments on real devices, done before anything depends on them
1. **Core vault:** US-01, US-02, US-03, US-17
2. **Entries:** US-04 to US-09
3. **Finding and organizing:** US-10 to US-13
4. **Polish and Android:** US-14, US-15, US-16 (start the layout early and polish it here)

## Fixed defaults (instead of settings)

- Auto-lock after **5 minutes** of inactivity (and after **30 seconds** in the background on Android)
- Clipboard cleared after **30 seconds**
- Generated password: **20 characters** with upper case, lower case, digits and symbols
- **Dark theme only**

## Out of scope for the MVP

- iOS
- Settings screen
- Several vaults open at once
- Cloud sync and sharing; merging changes made on two devices
- Import and export (KeePass `.kdbx`, CSV)
- Browser extension and autofill
- Biometric unlock, key files, TOTP codes
- Changing the master password
- Attachments, custom fields, entry history, recycle bin
- Light theme

## Technical decisions

See [technical-decisions.md](../technical-decisions.md).

- **TD-01 Vault format:** our own `.fevlock` format (Argon2id + XChaCha20-Poly1305). It is not KeePass-compatible.
- **TD-02 Saving:** atomic save with `.bak` on normal files, a separate strategy for Android picker files, and change detection.
- **TD-03 UI stack:** Tauri 2 + Svelte 5, all vault logic in the pure Rust crate `fevlock-core`, a strict security boundary, search in Rust.
- **TD-04 Smaller decisions:** platforms, config file, password strength, group names, single instance, timers.

## Shared Definition of Done

What every story must meet before it counts as done:

- All acceptance criteria pass on desktop and Android.
- No secret (master password, entry password, derived key) appears in logs, crash reports, temp files or the config file.
- Every vault change is saved to disk at once and safely (TD-02). Save problems are shown to the user (US-17).
- The UI follows the security boundary in TD-03.
- UI behaviour matches US-14 and US-15.
