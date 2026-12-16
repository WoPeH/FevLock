# US-17 — Handle save problems

**Priority:** Must

## User story
As a **user**, I want to **know at once when my changes could not be saved, and not lose them**,
so that **I can trust that what I see is what is stored on disk**.

## Save states

| State | Desktop (bottom bar) | Android |
|-------|----------------------|---------|
| Saving | "Saving…" (only if it takes longer than 300 ms) | Nothing shown |
| Saved | "✓ Saved" | Nothing shown |
| Not saved | "⚠ Not saved" in the warning colour; click for details | A banner at the top of the list |

## Acceptance criteria

### Write errors
1. **Given** a save fails (disk full, no permission, file locked by another program, I/O error, or lost Android permission), **then** the change stays in the app, the state becomes **Not saved**, and a banner explains the reason in plain words with **Retry** and **Save a copy as…** (on Android, the system "create file" picker).
2. **Given** the state is *Not saved*, **when** I make another change, **then** the app tries again to save the whole vault.
3. **Given** the state is *Not saved*, **when** I lock manually or close the app, **then** I am asked "Your changes aren't saved" with **Save a copy as…**, **Lock anyway** (or *Close anyway*) and **Cancel**.
4. **Given** the state is *Not saved*, **when** auto-lock or the Android background lock happens, **then** the app tries to save once more. If that fails, it writes an **encrypted recovery copy** (a normal `.fevlock` file, same key) to the app data folder and then locks. The next unlock of this vault offers to restore it (US-02 AC 11).

### File moved, deleted or changed outside FevLock
5. **Given** the vault file was moved or deleted while the vault was open, **when** the app tries to save, **then** no file is created silently. A banner says "The vault file was moved or deleted", with **Save it here again** and **Save a copy as…**. On Android 10 and later, where the old address can no longer be written, the first button is **Save it again…** (see US-18).
6. **Given** the vault file was changed outside FevLock (for example by another device through Dropbox), **when** the app tries to save, **then** it does **not** overwrite the file. A dialog says "This vault was changed outside FevLock", with:
   - **Overwrite with my version**: the other changes are lost.
   - **Save my version as a copy**: my changes go to a new file, and the app continues with that copy.
   - **Cancel**: nothing is written and the state stays *Not saved*.
7. **Given** I have no unsaved changes, **when** the window regains focus (on Android, the app comes back to the foreground) and the file was changed outside FevLock, **then** a banner "Vault changed outside FevLock" offers **Reload**. Reload decrypts the new file with the current key. If that fails, the vault locks and asks for the password.
8. **Given** any change check, **then** it compares the nonce in the file header with the last one FevLock read or wrote (TD-02). This works on every file system and on Android content URIs.

### Safety
9. **Given** any save error or crash, **then** the vault file on disk is always a complete old or new version, never a broken one (TD-02).

## Out of scope
Merging changes from two versions, file locking across devices.
