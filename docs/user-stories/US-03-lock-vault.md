# US-03 — Lock the vault

**Priority:** Must

## User story
As a **user**, I want the **vault to lock when I ask and when I stop using it**,
so that **nobody can see my passwords if I leave my device**.

## Acceptance criteria
1. **Given** the vault is open, **when** I click the **Lock** button or press `Ctrl+L` / `Cmd+L`, **then** the unlock screen is shown.
2. **Given** there is no keyboard, mouse or touch input for **5 minutes**, **then** the vault locks automatically.
3. **Given** I am on Android, **when** the app stays in the background for more than **30 seconds**, **then** the vault locks.
4. **Given** the vault locks, **then** the decrypted data and key are removed from memory, and any form input that was not saved is discarded.
5. **Given** a secret copied by FevLock is still on the clipboard, **when** the vault locks, **then** the clipboard is cleared, following the platform rules in US-09.
6. **Given** I am on Android, **then** the window uses `FLAG_SECURE`: the content is hidden in Recents, and screenshots and screen recording are blocked.
7. **Given** the window is minimized or the app is in the background, **then** the lock timers still work, because they run on the Rust / native side and not in the webview (TD-04).
8. **Given** the vault has changes that are not saved (US-17), **then** locking follows the rules in US-17 (AC 3 and AC 4).

## UI notes
- There is **one** Lock button per layout: at the bottom of the sidebar (desktop) or in the top app bar (Android).
- Locking uses the reverse of the unlock animation.

## Out of scope
Changing the auto-lock time, locking on screen lock or on system sleep.
