# US-08 — Delete an entry

**Priority:** Must

## User story
As a **user**, I want to **delete entries I no longer need**, with a quick way to undo,
so that **my vault stays tidy and I can't lose data by accident**.

## Acceptance criteria
1. **Given** an entry exists, **then** I can delete it from the **Delete** action in the details panel, the right-click menu (desktop) or a left swipe on the row (Android).
2. **Given** I delete an entry, **then** it is removed at once, the vault is saved, and a toast "Entry deleted — **Undo**" appears for **5 seconds**.
3. **Given** the toast is visible, **when** I click **Undo**, **then** the entry comes back with all its fields, group and original times, and the vault is saved.
4. **Given** the toast has gone, or the vault was locked, **then** the deletion is final.
5. **Given** a row is deleted, **then** it collapses with an animation and the rows below slide up.

## Privacy note
The deleted entry stays in the `.bak` file until the next save replaces it. `.bak` is encrypted with the same master password (TD-02).

## Out of scope
Recycle bin, deleting several entries at once.
