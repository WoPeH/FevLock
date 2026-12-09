# US-06 — View entry details

**Priority:** Must

## User story
As a **user**, I want to **see the details of an entry**,
so that **I can read or use its data**.

## Acceptance criteria
1. **Given** I select an entry, **then** its details open in the right panel (on Android, a detail screen slides in).
2. **Given** the details are open, **then** I see: icon, title, username, password, website URL, notes, group, and created/modified times.
3. **Given** the details are open, **then** the password is hidden behind a **fixed number of dots**, so its length is not revealed.
4. **Given** I click the eye icon, **then** the password is requested from the Rust core and shown. Until then the UI never holds it (see TD-03). It is hidden again when I select another entry, close the panel or lock the vault.
5. **Given** a website URL is set, **when** I click it, **then** it opens in the default browser.
6. **Given** the details are open, **then** username and password each have a **Copy** button (US-09), and the panel header has **Edit** and **Delete** actions.
7. **Given** I am on desktop, **when** I click × or press `Esc`, **then** the panel closes and the list keeps its selection.

## UI notes
- The panel works like the "Queue" panel in the reference: same background level, a title at the top and a close button.
- Empty fields are hidden, not shown as blank rows.

## Out of scope
Entry history, a password-strength badge on existing entries.
