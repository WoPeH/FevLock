# US-18 — Get back to a vault on Android

**Priority:** Must
**Resolves:** I-01 and I-02 ([defects.md](../testing/defects.md))
**Changes:** US-02 AC 9 and US-17 AC 5, on Android only. Desktop behaviour stays as it is.

## User story
As an **Android user**, I want to **always be able to get back to my vaults**,
so that **a vault on my phone never becomes unreachable, even after I open another file or the file is deleted**.

## Acceptance criteria

### Vaults on this phone (I-01)
1. **Given** app storage holds at least one vault other than the remembered one, **when** I tap **Open another vault** (unlock screen or "Vault file not found" screen) or **Open existing vault** (welcome screen), **then** a "Vaults on this phone" list opens instead of the system picker.
2. **Given** the list is shown, **then** each row shows the vault's display name (its file name without `.fevlock`) and when it was last changed (relative, for example "3d ago"). Rows are sorted by last change, newest first.
3. **Given** the list is shown, **then** it holds only files in app storage that end in `.fevlock` and have a valid FevLock header. The remembered vault, `.tmp` and `.bak` files, recovery copies and files with an invalid header are not listed.
4. **Given** the list is shown, **when** I tap a vault, **then** it becomes the remembered vault (path, vault id and display name in the app config), and the unlock screen shows it with the password field focused.
5. **Given** I unlock a vault chosen from the list, **then** it behaves like a vault created on the phone: it is saved with the normal strategy (TD-02 A), and its recovery copy is found by its vault id (US-02 AC 11).
6. **Given** the list is shown, **when** I tap **Browse files…**, **then** the system "open file" picker opens, and a picked file is handled as in US-02 AC 9 and US-16 AC 11.
7. **Given** app storage holds no vault other than the remembered one, **when** I tap **Open another vault** or **Open existing vault**, **then** the system picker opens straight away, as before.
8. **Given** the list is shown, **when** I press back or **Cancel**, **then** I return to the screen I came from, and the remembered vault is unchanged.
9. **Given** I choose a vault from the list or from the picker, **then** no vault file in app storage is changed, renamed or deleted.

### Saving a deleted picker file again (I-02)
10. **Given** a picker file was moved or deleted while the vault was open, and FevLock **can still write to the file's old address** (for example Android 9, where the address is the path), **when** I tap **Save it here again**, **then** the file is written again at that address, as in US-17 AC 5.
11. **Given** a picker file was moved or deleted and FevLock **can no longer write to the old address** (Android 10 and later: the file's address ends with the file), **then** the banner's button reads **Save it again…**, and tapping it opens the system "create file" picker with the old file name filled in.
12. **Given** I confirm the picker from AC 11, **then** the vault is written to the new file with its **current vault id** (it is the same vault, not a copy). The recovery copy is written first, the file is read back and compared (TD-02 B), the banner closes and the state becomes *Saved*.
13. **Given** the save in AC 12 succeeded, **then** FevLock keeps a lasting read/write permission for the new file, remembers its address and file name in the app config, and saves all later changes there.
14. **Given** the picker from AC 11 is open, **when** I cancel it, **then** nothing is written, the banner stays and the state stays *Not saved*.
15. **Given** writing to the file picked in AC 11 fails, **then** the save-error flow of US-17 AC 1 applies.
16. **Given** the picker from AC 11 is on screen, **then** the 30 s background lock waits, as for the other pickers FevLock opens.

## UI notes
- "Vaults on this phone" is a full-screen list in the same style as the entry list: a title, the rows, and **Browse files…** as a button at the bottom.
- Where Android allows it, the picker in AC 11 starts in the folder the file was in; otherwise it opens in its default folder. The file name is always filled in.
- The ellipsis in **Save it again…** shows that a picker opens next.
- Why not only **Save a copy as…** for I-02: a copy gets a new vault id, so it would lose the link to its recovery copy and to the vault's version history (TD-02).

## Out of scope
- A list of recently opened picker files (US-02 still has no list of recent vaults; this story lists only vaults stored in the app).
- Deleting, renaming or exporting vaults from the "Vaults on this phone" list.
- Moving a vault between app storage and shared storage.
- Desktop changes.
