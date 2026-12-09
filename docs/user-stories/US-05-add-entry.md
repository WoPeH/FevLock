# US-05 — Add an entry

**Priority:** Must

## User story
As a **user**, I want to **add a new login entry**,
so that **I can store a set of credentials**.

## Fields
| Field | Required | Notes |
|-------|----------|-------|
| Title | Yes | |
| Username | No | |
| Password | No | Show/hide toggle, **Generate** button |
| Website URL | No | |
| Notes | No | Multi-line |
| Group | Yes | Defaults to the selected group, or the default group (named "General" in a new vault) |

## Acceptance criteria
1. **Given** the vault is open, **when** I click **+ New entry** or press `Ctrl+N` / `Cmd+N`, **then** an empty form opens in the right panel (on Android, in a full-screen sheet) with focus on *Title*.
2. **Given** *Title* is empty, **then** **Save** is disabled.
3. **Given** I am in the password field, **when** I click **Generate**, **then** the generator opens (US-10).
4. **Given** I press **Save**, **then** the entry appears at its sorted place in the list with a short highlight, it is selected, its details are shown, and the vault is saved to disk.
5. **Given** I typed something into the form, **when** I press **Cancel** or `Esc`, **then** I am asked to confirm discarding it. If the form is empty, it closes with no question.
6. **Given** an entry is saved, **then** its *created* and *modified* times are set.

## Out of scope
Custom fields, attachments, entry templates (credit card, note and so on).
