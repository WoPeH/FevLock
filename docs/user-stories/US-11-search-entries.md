# US-11 — Search entries

**Priority:** Must

## User story
As a **user**, I want to **find an entry by typing part of its name**,
so that **I get to it in a second, even in a large vault**.

## Acceptance criteria
1. **Given** the vault is open, **then** a search field sits above the entry list. On desktop, `Ctrl+F` / `Cmd+F` moves focus to it.
2. **Given** I type in the search field, **then** the list filters as I type (no Enter needed). It matches any part of **title, username, URL and notes**, ignoring case. Search runs in the Rust core (TD-03); the UI gets back matching entries and the match positions.
3. **Given** a search is active, **then** it covers **all entries**, whatever group is selected in the sidebar.
4. **Given** results are shown, **then** the matching text in titles and usernames is highlighted.
5. **Given** nothing matches, **then** I see "No entries match '<query>'".
6. **When** I press `Esc` or click ×, **then** the search is cleared and the previous view comes back.
7. **Given** the vault has 1,000 entries, **then** results appear in under **50 ms** after each key press, including the round trip between UI and Rust core.
8. **Given** I typed a search, **then** the query is not stored anywhere.
9. **Given** results are shown, **when** I press ↓ in the search field, **then** focus moves to the first result.
10. **Given** I type quickly, **then** results for an older query never replace results for a newer one.

## Out of scope
Advanced search syntax, regex, search history.
