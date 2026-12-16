# US-09 — Copy username / password

**Priority:** Must

## User story
As a **user**, I want to **copy a username or password with one click**,
so that **I can paste it into a login form without showing it on screen**.

## Acceptance criteria
1. **Given** the details panel is open, **then** username and password each have a **Copy** button. Copying is done in the Rust core, so the password never passes through the UI layer (TD-03).
2. **Given** an entry is selected, the entry list has focus and no text is selected (desktop), **when** I press `Ctrl+B` / `Cmd+B`, **then** the username is copied. **When** I press `Ctrl+C` / `Cmd+C`, **then** the password is copied. (These shortcuts match KeePass.) In any other case `Ctrl+C` is the normal text copy (TD-03).
3. **Given** I copy the password, **then** a toast "Password copied — clears in 30s" appears with a bar that shrinks as time passes.
4. **Given** I click a Copy button, **then** its icon changes into a checkmark for about 1 second.

### Clearing the clipboard

| Platform / situation | After 30 s, on lock, on app exit |
|----------------------|----------------------------------|
| **Desktop** | Cleared **only if the clipboard still holds the copied value**. Anything the user copied later is left alone |
| **Android, FevLock in the foreground** | Same as desktop |
| **Android, FevLock in the background** | Android 10+ does not let background apps read the clipboard, so FevLock **clears it without checking**. Something the user copied later may be removed; this is accepted for security |

5. **Given** the situations in the table, **then** the clipboard is cleared as described.
6. **Given** the 30 s timer, **then** it runs on the Rust / native side, so it keeps working when the window is hidden (TD-04).
7. **Given** I copy a password, **then** it is marked as sensitive where the OS supports it: on Windows it is kept out of clipboard history and cloud clipboard; on Android 13+ it is flagged with `EXTRA_IS_SENSITIVE` so the system preview hides it.

### Known limitation
If Android kills FevLock before the 30 seconds pass, the clipboard cannot be cleared. Spike S2, an early experiment on real devices ([technical-decisions.md](../technical-decisions.md#spikes--early-experiments)), showed that clearing from the background works: FevLock writes an empty clip over its copy.

## Out of scope
Auto-type, copying the URL or notes with shortcuts.
