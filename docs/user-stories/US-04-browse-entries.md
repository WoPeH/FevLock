# US-04 — Browse entries

**Priority:** Must

## User story
As a **user**, I want to **see all my entries in a clean list**,
so that **I can quickly find the one I need**.

## Acceptance criteria
1. **Given** I unlock the vault, **then** **All entries** is selected in the sidebar and all entries are listed.
2. **Given** the list is shown, **then** each row shows: an icon (a letter avatar with a colour based on the title), the **title**, the **username** in muted text below it, the **website domain**, a **favorite heart** and the **last modified** time (relative, for example "3d ago").
3. **Given** the list is shown, **then** entries are sorted by title, A–Z, ignoring case.
4. **Given** I am on desktop, **when** I hover over a row, **then** its background lightens slightly. **When** I click a row, **then** it stays highlighted with a rounded background and its details open (US-06).
5. **Given** the list has focus, **when** I press ↑ / ↓, **then** the selection moves. **When** I press Enter, **then** the details open.
6. **Given** the vault or the current view has no entries, **then** I see an empty state with short text ("No entries yet") and an **Add entry** button.
7. **Given** the vault has 1,000 entries, **then** the list scrolls smoothly at 60 fps (use a virtualized list).

## UI notes
- Row layout follows the reference: two lines on the left (title + muted subtitle), a middle column, and small icons and metadata on the right.
- Rows have no borders. Spacing and hover/selection backgrounds separate them.

## Out of scope
Sorting by other columns, choosing which columns to show, custom entry icons.
