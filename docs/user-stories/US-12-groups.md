# US-12 — Organize entries into groups

**Priority:** Must

## User story
As a **user**, I want to **sort my entries into groups** (for example Work, Personal, Banking),
so that **a large vault stays easy to browse**.

## Acceptance criteria
1. **Given** a new vault is created, **then** it has one group, the **default group**, named **General**. It is identified by its id, not its name (TD-04).
2. **Given** the vault is open, **then** the sidebar lists the groups below *All entries* / *Favorites*, each with its number of entries (like the playlists in the reference). The default group is listed first, and the others follow A–Z.
3. **Given** I click **+ New group**, **then** an inline name field appears in the sidebar. Enter saves it and `Esc` cancels. Leading and trailing spaces are removed, names must be 1–64 characters, and they must be unique **ignoring case** ("Work" and "work " count as the same, TD-04).
4. **Given** a group exists, **then** I can rename it (double-click or right-click → *Rename*) and delete it (right-click → *Delete*). On Android, long-press opens the same menu.
5. **Given** I delete a group that has entries, **then** I am asked to confirm, and its entries move to the **default group**.
6. **Given** the default group, **then** I can rename it like any group, but *Delete* is disabled with the hint "The default group can't be deleted".
7. **Given** I select a group, **then** the list shows only that group's entries.
8. **Given** I edit an entry, **then** I can move it to another group with the *Group* field (US-07).
9. *(Should)* **Given** I am on desktop, **when** I drag an entry row onto a group in the sidebar, **then** the entry moves to that group and the group highlights while I drag over it.

## Out of scope
Nested groups, group icons or colours, changing group order by hand, choosing a different default group.
