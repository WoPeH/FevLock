# Open defects

Defects found and not yet fixed. A defect leaves this list when the fix and its regression
test are committed; fixed defects are recorded in the phase notes of
[android-e2e-plan.md](android-e2e-plan.md).

| ID | Story | Found | Platform |
|---|---|---|---|
| D-01 | US-13 AC 1, US-16 | 2026-12-13, Samsung Galaxy S23, release build | Android |

## D-01 — Tapping a row's heart after a search opens the keyboard

**Steps**
1. Unlock a vault on the phone.
2. Tap the search field.
3. Close the keyboard with back.
4. Tap the heart on a row.

**Expected:** the entry is added to or removed from favorites; the keyboard stays closed and
the list does not move.

**Actual:** the favorite changes, then the keyboard opens and the page shrinks above it.

**Cause (from the code, not yet confirmed by a test):** the heart cancels `pointerdown`
(`EntryList.svelte`), so the tap does not move focus and the search field keeps it after back
hides the keyboard. Android WebView shows the keyboard after a tap while a text field has
focus.

**Status:** open; to be fixed with the US-13 tests (part 3e), with a regression test.
