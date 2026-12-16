# Defects and improvements

Bugs (defects) and improvements found while the tests were written and run. An improvement is
a gap in the stories rather than a break from them.

All 12 defects are fixed, and each has a regression test: a test that fails if the bug comes
back. The list was started at the end of part 3d of the test plan; the 7 problems fixed before
then are described in that part's notes and are not numbered. Both improvements became story [US-18](../user-stories/US-18-android-vault-access.md).
The [test plan](android-e2e-plan.md) describes each cause and fix, in the notes of the part
named in the table.

A new defect or improvement is added here while it is open. A defect is closed when its fix and
regression test are committed; an improvement is closed when the owner decides what to do
about it.

## Open

None.

## Defects

"Android 9" means the API 28 emulator with WebView 105, the oldest version FevLock supports.
The test files are in `autoqa/specs/`.

| ID | What went wrong | Where | Found by | Fixed in part | Regression test |
|---|---|---|---|---|---|
| D-01 | After a search and Back, a tap on a row's heart opened the keyboard | Android | Checking by hand on a phone; a new test then confirmed the cause | 3e | `us-13-favorites.e2e.ts`, test D-01 |
| D-02 | Controls were too small to tap (the search field 32 dp high, the hearts 24 × 24 dp). This WebView reports a mouse, and the touch sizes were only used for a touch screen | Android 9 | The touch-target tests (US-16 AC 7) | 4b | The touch-target tests in `us-16-android-layout.e2e.ts` |
| D-03 | The copy toast was drawn over bottom sheets: after Copy username, the reopened row menu's Copy password lay under it | Android | The US-16 AC 6 test: the tap was refused | 4b | `us-16-android-layout.e2e.ts`, test D-03 |
| D-04 | Touch areas under 48 dp: the unlock screen's links, the website link, the password eye, Generate, the length slider and the toast buttons | Android | The touch-target tests (US-16 AC 7) | 4b | The touch-target tests in `us-16-android-layout.e2e.ts` |
| D-05 | On the details screen the copy toast covered the Copy password button on a short screen (360 × 728 dp) | Android 9 | The US-09 AC 1 test: the tap was refused | 4b | `us-16-android-layout.e2e.ts`, test D-05 |
| D-06 | With the keyboard open, a tap on Save or Cancel sometimes did nothing: the form jumped as the text field lost focus, and the tap landed on something else | Android 9 | The US-05, US-06 and US-07 form tests | 4b | `us-16-android-layout.e2e.ts`, test D-06 |
| D-07 | After Save a copy as…, the app lost access to the copy at the next lock or restart and said "Vault file not found". The picker had given only a temporary permission | Android | The US-17 AC 1 and AC 3 tests | 5a | The US-17 AC 1 and AC 3 tests in `us-17-save-problems.e2e.ts` |
| D-08 | "Vault changed outside FevLock" never showed: the check waited for a window event that Android's WebView does not send | Android | The US-17 AC 7 tests | 5b | A UI unit test, and the US-17 AC 7 tests |
| D-09 | A picked file deleted while the vault was open showed a write error with Retry, instead of "The vault file was moved or deleted" | Android 10 and later | The US-17 AC 5 test | 5b | The US-17 AC 5 test |
| D-10 | A picked file deleted while the vault was locked showed the unlock screen, instead of "Vault file not found" with Save recovery copy as… | Android 9 | The US-02 AC 4 test | 5b | The US-02 AC 4 test in `us-02-unlock-vault.e2e.ts` |
| D-11 | After Discard, the question "Restore unsaved changes?" came back at every unlock | Android | The US-02 AC 11 Discard test | 5c | A Rust test, and the US-02 AC 11 Discard test |
| D-12 | After Restore, Restore anyway or Save as a copy, the list kept showing the old entries while the count showed the restored vault | Android and desktop | The US-02 AC 11 tests | 5c | A UI unit test, and the US-02 AC 11 tests |

## Improvements

| ID | What was missing | Found by | Outcome |
|---|---|---|---|
| I-01 | A vault kept in the app's own storage could not be opened again after Open another vault: the system picker does not show that storage | Writing the tests | US-18 AC 1–9, "Vaults on this phone" (part 18a) |
| I-02 | On Android 10 and later, Save it here again could not bring back a deleted picked file: the file's address ends with the file, so it cannot be written again | Spike SP7 and the US-17 AC 5 tests | US-18 AC 10–16, "Save it again…" (part 18b) |
