# US-07 — Edit an entry

**Priority:** Must

## User story
As a **user**, I want to **change an existing entry**,
so that **my stored credentials stay up to date**.

## Acceptance criteria
1. **Given** the details of an entry are open, **when** I click **Edit** or press `Ctrl+E` / `Cmd+E`, **then** the panel switches to a form with the same fields as US-05, already filled in, **except the password**.
2. **Given** the entry has a password, **then** the password field starts in the **"unchanged"** state. It shows fixed dots and the hint "Unchanged", and the UI does not receive the stored password (TD-03).
3. **Given** the password field is *unchanged*, **when** I type in it or use **Generate** (US-10), **then** the new value replaces the old password when I save.
4. **Given** the password field is *unchanged*, **when** I click the eye icon, **then** the current password is requested from the Rust core and shown in the field, and from then on the field holds a normal editable value.
5. **Given** I did not touch the password field, **when** I save, **then** the old password is kept (the UI sends `Unchanged`).
6. **Given** I clear an editable password field and save, **then** the entry is saved with no password.
7. **Given** I press **Save** after making changes, **then** they are applied, the *modified* time is updated, the vault is saved, and the panel shows details again.
8. **Given** I press **Save** without changing anything, **then** the panel goes back to details and the vault file is not written.
9. **Given** I changed the title, **then** the entry moves to its new sorted place in the list with an animation.
10. **Given** I made changes, **when** I press **Cancel** or `Esc`, **then** I am asked to confirm discarding them. If nothing changed, the form closes with no question.
11. **Given** the form is open, **then** the same validation as US-05 applies (*Title* required).
12. **Given** the panel switches between details and edit mode, **then** it cross-fades and does not jump in size.

## Out of scope
Editing several entries at once, entry history and restoring old versions.
