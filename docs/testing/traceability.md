# Traceability matrix (Android)

For each acceptance criterion (AC: one testable rule of a
[user story](../user-stories/README.md)): how it is covered on Android, by which suite, and
the test once it exists. The rules behind it are in [test-strategy.md](test-strategy.md);
terms are explained in the [glossary](../glossary.md).

**Status values**

| Status | Meaning |
|---|---|
| `planned` | An Android E2E test will cover it; not written yet |
| `automated` | An E2E test covers it (see the Test column) |
| `lower-level` | Covered by Rust or Vitest tests; no E2E needed |
| `manual` | Not automated. The checks in strategy §12 are done by hand on a phone for each release APK; speed on a phone is not checked (strategy §12, [plan, phase 8](android-e2e-plan.md#phase-8--performance-trends-optional-rejected)) |
| `n/a` | Does not apply to Android (desktop-only: keyboard shortcuts, hover, window size…) |

**Suites:** smoke, reg (regression), plat (`@android-platform`), save (`@save-problems`),
gate (release gate). Tests are named after the criterion, for example
`US-08 AC3: …`, so a search for `US-08 AC3` finds them.

**Summary:** the user stories have 158 acceptance criteria. 13 are desktop-only (`n/a`). Of
the 145 that apply to Android, 134 are covered by automated tests (127 end to end, 7 by
lower-level tests only) and 11 are `manual`. The release-build and Definition of Done rules at
the end, and the US-16 UI notes row, are automated as well.

Last updated: 2026-12-16.

---

## US-01 Create a vault

| AC | What is checked on Android | Suite | Status | Test |
|---|---|---|---|---|
| 1 | First start shows Create and Open | smoke | automated | `specs/us-01-create-vault.e2e.ts` |
| 2 | Create (no location step) → empty list; file is in app storage `vaults/` (`check_vault`) | smoke | automated | `specs/us-01-create-vault.e2e.ts` |
| 3 | Mismatch disables Create | — | lower-level | — |
| 4 | Under 8 characters disables Create | — | lower-level | — |
| 5 | Strength meter follows the typing: Weak, Fair, Strong from the real Rust scorer | reg | automated | `specs/us-01-create-vault.e2e.ts` |
| 6 | Weak shows a warning; Create stays enabled and makes the vault (`check_vault`) | reg | automated | `specs/us-01-create-vault.e2e.ts` |
| 7 | Overwrite question. On Android: a used name gets " (2)"; the older file is byte-identical | reg | automated | `specs/us-01-create-vault.e2e.ts` |
| 8 | After a restart, the vault is remembered | smoke | automated | `specs/us-01-create-vault.e2e.ts` |

## US-02 Unlock a vault

| AC | What is checked on Android | Suite | Status | Test |
|---|---|---|---|---|
| 1 | Unlock screen shows the vault name; field focused | smoke | automated | `specs/us-02-unlock-vault.e2e.ts` |
| 2 | Right password opens the list; the vault file is unchanged (`check_vault`) | smoke | automated | `specs/us-02-unlock-vault.e2e.ts` |
| 3 | Wrong password: message, field cleared and focused, `shake` class | smoke | automated | `specs/us-02-unlock-vault.e2e.ts` |
| 4 | A picked file deleted while locked → "Vault file not found" with its name, Open another vault, Create new vault and Save recovery copy as…, which saves the last changes to a new file that becomes the remembered vault. On Android 10+ deleting the file also takes the permission away, so this is the lost-permission path too. A file in app storage gone → the same screen with the path, no recovery button | save | automated | `specs/us-02-unlock-vault.e2e.ts` |
| 5 | Broken magic, truncated header, KDF memory over the limit → "can't be opened" (picker on the welcome screen) | reg | automated | `specs/us-02-unlock-vault.e2e.ts` |
| 6 | Newer version → its message | reg | automated | `specs/us-02-unlock-vault.e2e.ts` |
| 7 | Unknown KDF or cipher → its message | reg | automated | `specs/us-02-unlock-vault.e2e.ts` |
| 8 | Files from 5–7 unchanged (sha256 before and after); for 4, nothing is written in place of the missing file | reg, save | automated | `specs/us-02-unlock-vault.e2e.ts` |
| 9 | Open another vault with the picker → the unlock screen shows the file's name, then (after an unlock) the vault's name; `config.json` holds its `content://` address and vault id; the vault opened before is unchanged. With other vaults in app storage, a list comes first: US-18 | plat | automated | `specs/us-02-unlock-vault.e2e.ts` |
| 10 | Progress shown during unlock; the page keeps drawing frames (slow-KDF vault, about 1 s) | reg | automated | `specs/us-02-unlock-vault.e2e.ts` |
| 10 | About 1 s on a mid-range phone | — | manual | — |
| 11 | Recovery copy of a picked file (its older version written back while locked): same version → nothing asked. Newer → "Restore unsaved changes from <date, time>?" (today's date, phone's format); Restore saves it to the file; Discard leaves the file and deletes the copy; neither is asked again. Changed since → Restore anyway saves it over the file; Save as a copy writes a new file (new vault id) that becomes the remembered vault, the picked file unchanged | save | automated | `specs/us-02-unlock-vault.e2e.ts` |

## US-03 Lock the vault

| AC | What is checked on Android | Suite | Status | Test |
|---|---|---|---|---|
| 1 | Lock in the app bar → unlock screen | smoke | automated | `specs/us-03-lock-vault.e2e.ts` |
| 2 | Idle lock (60 s in the e2e APK); a touch starts the time again | plat | automated | `specs/us-03-lock-vault.e2e.ts` |
| 3 | 20 s in the background: still open; 35 s: locked | plat | automated | `specs/us-03-lock-vault.e2e.ts` |
| 4 | Unsaved form input is gone after a lock | plat | automated | `specs/us-03-lock-vault.e2e.ts` |
| 5 | Clipboard cleared on lock; something copied later is kept | plat | automated | `specs/us-03-lock-vault.e2e.ts` |
| 6 | FLAG_SECURE on the window of the release build (`dumpsys window`) | gate | automated | `specs/release-gate.gate.ts` |
| 6 | Recents card is blank | — | manual | — |
| 7 | Timers work in the background: the clipboard is cleared while the app is still in the background (US-09 AC 6) | plat | automated | `specs/us-09-copy-to-clipboard.e2e.ts` |
| 8 | Unsaved changes follow US-17 AC 3–4 | save | automated | `specs/us-17-save-problems.e2e.ts` |

## US-04 Browse entries

| AC | What is checked on Android | Suite | Status | Test |
|---|---|---|---|---|
| 1 | After unlock, All is active, the count is right and every entry is listed | reg | automated | `specs/us-04-browse-entries.e2e.ts` |
| 2 | A row shows avatar, title, muted username below it, heart, relative time (`check_vault --entries`). Phones have no website column | reg | automated | `specs/us-04-browse-entries.e2e.ts` |
| 3 | Sorted A–Z ignoring case (100 entries, lower-case titles included) | reg | automated | `specs/us-04-browse-entries.e2e.ts` |
| 4 | Hover and click (desktop) | — | n/a | — |
| 5 | Arrow keys and Enter (desktop) | — | n/a | — |
| 6 | Empty state with Add entry: an empty vault, and Favorites with no favorites | reg | automated | `specs/us-04-browse-entries.e2e.ts` |
| 7 | 60 fps with 1,000 entries | — | manual | — |

## US-05 Add an entry

| AC | What is checked on Android | Suite | Status | Test |
|---|---|---|---|---|
| 1 | FAB opens a full-screen sheet, Title focused | smoke | automated | `specs/us-05-add-entry.e2e.ts` |
| 2 | Save disabled with an empty title | — | lower-level | — |
| 3 | Generate opens the generator | reg | automated | `specs/us-05-add-entry.e2e.ts` |
| 4 | Save → details shown, sorted place, file saved (oracle). The short highlight is not checked | smoke | automated | `specs/us-05-add-entry.e2e.ts` |
| 5 | Cancel or system back asks when something was typed (Keep editing / Discard, nothing saved); closes when empty | reg | automated | `specs/us-05-add-entry.e2e.ts` |
| 6 | Created and modified times set (`check_vault --entries`) and shown in the details | reg | automated | `specs/us-05-add-entry.e2e.ts` |

## US-06 View entry details

| AC | What is checked on Android | Suite | Status | Test |
|---|---|---|---|---|
| 1 | Tap → detail screen | smoke | automated | `specs/us-06-view-entry.e2e.ts` |
| 2 | All fields shown (compared with `check_vault --entries`); empty ones not rendered | reg | automated | `specs/us-06-view-entry.e2e.ts` |
| 3 | Same 8 dots for a 3- and a 64-character password | reg | automated | `specs/us-06-view-entry.e2e.ts` |
| 4 | Reveal shows the password; hidden again after back (the only way to another entry on the phone) and after a lock | reg | automated | `specs/us-06-view-entry.e2e.ts` |
| 5 | A website opens in the browser: Android starts a VIEW intent from FevLock for the stored address (logcat), another app takes it and FevLock leaves the front; the details stay open | plat | automated | `specs/us-06-view-entry.e2e.ts` |
| 6 | Copy (small and large), Edit and Delete are there | reg | automated | `specs/us-06-view-entry.e2e.ts` |
| 7 | × / Esc (desktop); system back is US-16 AC 3 | — | n/a | — |

## US-07 Edit an entry

| AC | What is checked on Android | Suite | Status | Test |
|---|---|---|---|---|
| 1 | Edit opens the form filled in (compared with `check_vault --entries`), without the password | reg | automated | `specs/us-07-edit-entry.e2e.ts` |
| 2 | Password field starts "Unchanged": empty, 8-dot placeholder, hint; the stored password is not in the page | reg | automated | `specs/us-07-edit-entry.e2e.ts` |
| 3 | Typing or Generate replaces the password (the copied password after saving) | reg | automated | `specs/us-07-edit-entry.e2e.ts` |
| 4 | Reveal in the Unchanged field makes it editable | reg | automated | `specs/us-07-edit-entry.e2e.ts` |
| 5 | Untouched password: the old one still copies after saving | reg | automated | `specs/us-07-edit-entry.e2e.ts` |
| 6 | Cleared password saves as none (`check_vault --entries`: no password) | reg | automated | `specs/us-07-edit-entry.e2e.ts` |
| 7 | Save applies changes, modified time updated, created kept, file saved, details shown | reg | automated | `specs/us-07-edit-entry.e2e.ts` |
| 8 | Save with no changes doesn't write the file (sha256 unchanged) | reg | automated | `specs/us-07-edit-entry.e2e.ts` |
| 9 | Changed title moves the row to its sorted place | reg | automated | `specs/us-07-edit-entry.e2e.ts` |
| 10 | Cancel asks when changed (Discard: file unchanged); closes when not | reg | automated | `specs/us-07-edit-entry.e2e.ts` |
| 11 | Title required | — | lower-level | — |
| 12 | Cross-fade without a size jump | — | manual | — |

## US-08 Delete an entry

| AC | What is checked on Android | Suite | Status | Test |
|---|---|---|---|---|
| 1 | Delete from details and the long-press menu; swipe left in AC 3 | smoke, reg | automated | `specs/us-08-delete-entry.e2e.ts` |
| 2 | Gone at once, file saved (`check_vault`), "Entry deleted" toast with Undo | reg | automated | `specs/us-08-delete-entry.e2e.ts` |
| 3 | Undo brings back every field, group and time (oracle hash matches); deleted by a left swipe | smoke | automated | `specs/us-08-delete-entry.e2e.ts` |
| 4 | Undo at 4 s works; toast there at 4 s, gone at 6 s; final after a lock | reg | automated | `specs/us-08-delete-entry.e2e.ts` |
| 5 | Collapse animation | — | manual | — |

## US-09 Copy username / password

| AC | What is checked on Android | Suite | Status | Test |
|---|---|---|---|---|
| 1 | Large copy buttons put the username and the password on the clipboard (read through Appium) | reg | automated | `specs/us-09-copy-to-clipboard.e2e.ts` |
| 2 | Ctrl+B / Ctrl+C (desktop) | — | n/a | — |
| 3 | "Password copied — clears in 30s" toast; its bar shrinks at about 1/30 of its width per second | reg | automated | `specs/us-09-copy-to-clipboard.e2e.ts` |
| 4 | Each copy button, small and large, shows the checkmark for 0.8–1.5 s (timed in the page) | reg | automated | `specs/us-09-copy-to-clipboard.e2e.ts` |
| 5 | Foreground: cleared at 30 s; later user copy kept. Background: cleared | plat | automated | `specs/us-09-copy-to-clipboard.e2e.ts`, `specs/us-03-lock-vault.e2e.ts` (on lock) |
| 6 | The 30 s timer works with the app in the background | plat | automated | `specs/us-09-copy-to-clipboard.e2e.ts` |
| 7 | Sensitive flag (dots in the keyboard's clipboard preview) | — | manual | — |

## US-10 Generate a password

| AC | What is checked on Android | Suite | Status | Test |
|---|---|---|---|---|
| 1 | Generate opens a bottom sheet with a password; a slow tap on the dimmed form closes only the sheet | reg | automated | `specs/us-10-generate-password.e2e.ts` |
| 2 | Defaults: 20 characters, all four sets | reg | automated | `specs/us-10-generate-password.e2e.ts` |
| 3 | Slider 8–64 (finger drag); toggles; the last set can't be turned off | reg | automated | `specs/us-10-generate-password.e2e.ts` |
| 4 | Preview updates on every change and Regenerate (under 300 ms, page clock) | reg | automated | `specs/us-10-generate-password.e2e.ts` |
| 5 | Use password fills the field and closes | reg | automated | `specs/us-10-generate-password.e2e.ts` |
| 6 | Every enabled set in 10 samples at 8 characters, and with a set off; randomness in Rust tests | reg | automated | `specs/us-10-generate-password.e2e.ts` |
| 7 | Reopening starts from the defaults | reg | automated | `specs/us-10-generate-password.e2e.ts` |

## US-11 Search entries

| AC | What is checked on Android | Suite | Status | Test |
|---|---|---|---|---|
| 1 | Search field above the list (Ctrl+F is desktop) | reg | automated | `specs/us-11-search.e2e.ts` |
| 2 | Filters while typing over title, username, URL, notes, ignoring case (results compared with `check_vault --entries`) | reg | automated | `specs/us-11-search.e2e.ts` |
| 3 | Searches every group | reg | automated | `specs/us-11-search.e2e.ts` |
| 4 | Matches highlighted | reg | automated | `specs/us-11-search.e2e.ts` |
| 5 | "No entries match" message | reg | automated | `specs/us-11-search.e2e.ts` |
| 6 | × or system back clears and restores the view | reg | automated | `specs/us-11-search.e2e.ts` |
| 7 | Under 50 ms with 1,000 entries | — | manual | — |
| 8 | The query is not in `config.json`, the app's folder, Downloads or logcat (searched on the computer, as UTF-8 and UTF-16LE) | reg | automated | `specs/us-11-search.e2e.ts` |
| 9 | ↓ to the first result (keyboard) | — | n/a | — |
| 10 | Older results never replace newer ones | — | lower-level | — |

## US-12 Groups

| AC | What is checked on Android | Suite | Status | Test |
|---|---|---|---|---|
| 1 | A new vault has General | reg | automated | `specs/us-12-groups.e2e.ts` |
| 2 | Groups tab: counts, default first, others A–Z | reg | automated | `specs/us-12-groups.e2e.ts` |
| 3 | New group: saved, trimmed, duplicate (ignoring case) rejected | reg | automated | `specs/us-12-groups.e2e.ts` |
| 4 | Rename and delete through the long-press menu | reg | automated | `specs/us-12-groups.e2e.ts` |
| 5 | Deleting a group asks, then moves its entries to the default group | reg | automated | `specs/us-12-groups.e2e.ts` |
| 6 | The default group can't be deleted | reg | automated | `specs/us-12-groups.e2e.ts` |
| 7 | Opening a group lists only its entries | reg | automated | `specs/us-12-groups.e2e.ts` |
| 8 | The Group field moves an entry | reg | automated | `specs/us-12-groups.e2e.ts` |
| 9 | Drag a row onto a group (desktop) | — | n/a | — |

## US-13 Favorites

| AC | What is checked on Android | Suite | Status | Test |
|---|---|---|---|---|
| 1 | Heart toggles in the row and on the detail screen | reg | automated | `specs/us-13-favorites.e2e.ts` |
| 2 | Pop animation | — | manual | — |
| 3 | Favorites tab lists only favorites | reg | automated | `specs/us-13-favorites.e2e.ts` |
| 4 | Saved at once; still a favorite after lock and unlock | reg | automated | `specs/us-13-favorites.e2e.ts` |
| 5 | Removed favorite leaves the Favorites list | reg | automated | `specs/us-13-favorites.e2e.ts` |
| 6 | Heart touch target at least 48 × 48 dp, in the list and on the detail screen | plat | automated | `specs/us-16-android-layout.e2e.ts` |

## US-14 Look and layout (desktop)

| AC | What is checked on Android | Suite | Status | Test |
|---|---|---|---|---|
| 1–3, 5, 6, 8 | Desktop window, keyboard and hover rules | — | n/a | — |
| 4 | Text contrast (optional axe-core scan in the WebView) | — | manual | — |
| 7 | Shared spacing and colour tokens (code review) | — | n/a | — |

## US-15 Animations and performance

| AC | What is checked on Android | Suite | Status | Test |
|---|---|---|---|---|
| 1 | 60 fps | — | manual | — |
| 2 | Input never blocked by an animation | — | manual | — |
| 3 | Feedback within 100 ms | — | manual | — |
| 4 | Remove animations is followed (US-16 AC 16) | plat | automated | `specs/us-16-android-layout.e2e.ts` |
| 5 | Cold start within 2 s on a phone | — | manual | — |
| 5 | The release build starts cold to the welcome screen within 10 s on the emulator; first-frame time (`am start -W`) and time to the welcome screen recorded, median of 3 (not judged) | gate | automated | `specs/release-gate.gate.ts` |
| 6 | UI responsive while the key is derived | — | manual | — |

## US-16 Android layout

| AC | What is checked on Android | Suite | Status | Test |
|---|---|---|---|---|
| 1 | List is home; search on top; bottom nav All / Favorites / Groups | smoke | automated | `specs/us-16-android-layout.e2e.ts` |
| 2 | Groups tab → tap a group → its entries | reg | automated | `specs/us-12-groups.e2e.ts` |
| 3 | Detail screen; system back returns at the same scroll position. Back closes one layer at a time (generator, edit form, details; "Discard changes?" keeps editing) | smoke, plat | automated | `specs/us-06-view-entry.e2e.ts`, `specs/us-16-android-layout.e2e.ts` |
| 4 | FAB → full-screen add sheet | smoke | automated | `specs/us-05-add-entry.e2e.ts` |
| 5 | Swipe left deletes with Undo; swipe right copies the password and keeps the entry | smoke, plat | automated | `specs/us-08-delete-entry.e2e.ts`, `specs/us-16-android-layout.e2e.ts` |
| 6 | Long-press menu: Copy username, Copy password, Edit, Delete, in that order; each does its action | plat | automated | `specs/us-16-android-layout.e2e.ts`, `specs/us-08-delete-entry.e2e.ts` (Delete) |
| 7 | Touch targets at least 48 × 48 dp on each screen (hit-tested); nothing wider than 360 dp; content clear of the status bar, navigation bar and a simulated cutout; the app's colour behind the bars | plat | automated | `specs/us-16-android-layout.e2e.ts` |
| 7 | With the keyboard open the edit form scrolls; every field keeps its size | plat | automated | `specs/us-16-android-layout.e2e.ts` |
| 8 | Lock in the top app bar | smoke | automated | `specs/us-03-lock-vault.e2e.ts` |
| 9 | FLAG_SECURE on the window of the release build (`dumpsys window`) | gate | automated | `specs/release-gate.gate.ts` |
| 10 | A created vault is in app storage | reg | automated | `specs/us-01-create-vault.e2e.ts` |
| 11 | Picker open: `config.json` holds the `content://` address; a lasting read/write permission (`dumpsys activity permissions`); no copy in app storage. A delete is saved into the picked file (`check_vault`), which gets shorter | plat | automated | `specs/us-16-android-layout.e2e.ts` |
| 11 | Remembered after a phone restart | — | manual | — |
| 12 | Save a copy writes a copy with the same contents and a new vault id (`check_vault`); FevLock stays on its vault and later changes leave the copy unchanged; leaving the picker makes no file | plat | automated | `specs/us-16-android-layout.e2e.ts` |
| 13 | One-time "stored only on this phone" banner: shown after creating, Dismiss, still gone after a restart. **Save a copy** in it saves a copy (`check_vault`) and the banner goes | smoke, plat | automated | `specs/us-16-android-layout.e2e.ts` |
| 14 | Release APK (`aapt2`): no ADB backup or cloud backup before Android 12 (`allowBackup`, `fullBackupContent` false); data extraction rules: cloud backup excludes every domain, device transfer takes only `vaults/` and `config.json` | gate | automated | `specs/release-gate.gate.ts` |
| 14 | Device-to-device transfer | — | manual | — |
| 15 | Back on the list leaves the app without locking | plat | automated | `specs/us-16-android-layout.e2e.ts` |
| 16 | Remove animations → reduced motion after a restart: no heart pop, no + button transition | plat | automated | `specs/us-16-android-layout.e2e.ts` |
| UI notes | "Follow Android habits": back with the keyboard open closes only the keyboard | plat | automated | `specs/us-16-android-layout.e2e.ts` |

## US-17 Save problems

| AC | What is checked on Android | Suite | Status | Test |
|---|---|---|---|---|
| 1 | Write error (read-only `vaults/`, SP5): the change stays, Not saved banner with the reason, Retry and Save a copy as…; the file is the old version. Retry saves; Save a copy as… writes a copy (new vault id) that FevLock goes on with, with a lasting permission | save | automated | `specs/us-17-save-problems.e2e.ts` |
| 1 | Write error on a picker file (a refused write, a lost permission) | — | lower-level | — |
| 2 | Another change retries the save, and saves the whole vault | save | automated | `specs/us-17-save-problems.e2e.ts` |
| 3 | Not saved + Lock → "Your changes aren't saved": Cancel, Lock anyway (no recovery copy, change gone), Save a copy as… then lock (the copy is remembered after a restart) | save | automated | `specs/us-17-save-problems.e2e.ts` |
| 4 | Not saved + 35 s in the background: the cause gone meanwhile → saved before the lock, no recovery copy. Still failing → recovery copy with the change, the file the old version (checked while still in the background); the next unlock asks, and Restore saves it and deletes the copy | save | automated | `specs/us-17-save-problems.e2e.ts` |
| 4 | The idle auto-lock takes the same path | — | lower-level | — |
| 5 | Picked file deleted → "The vault file was moved or deleted" with Save it here again (Android 9) or Save it again… (Android 10 and later, US-18 AC 11) and Save a copy as…; no file is made; Save a copy as… keeps the changes in a new file | save | automated | `specs/us-17-save-problems.e2e.ts` |
| 5 | Save it here again writes the file again where it was (Android 9; Android 10 and later: US-18 AC 11) | save | automated | `specs/us-17-save-problems.e2e.ts` |
| 6 | Picked file changed outside (written in place), then a change → the dialog opens by itself. Cancel: file byte-identical, banner with Resolve…; Overwrite with my version; Save my version as a copy (new vault id, remembered; the changed file untouched) | save | automated | `specs/us-17-save-problems.e2e.ts` |
| 7 | Outside change, nothing unsaved, Home and back → "Vault changed outside FevLock"; Reload shows that version and writes nothing; a file the key can't open → Reload locks and explains | save | automated | `specs/us-17-save-problems.e2e.ts` |
| 8 | Change check by header nonce | — | lower-level | — |
| 9 | Each US-17 test ends by checking with `check_vault` which complete version every file it touched holds | save | automated | `specs/us-17-save-problems.e2e.ts` |
| 9 | A save interrupted midway (leftover `.tmp`, `.bak`) | — | lower-level | — |

## US-18 Get back to a vault on Android

| AC | What is checked on Android | Suite | Status | Test |
|---|---|---|---|---|
| 1 | Open another vault (unlock screen, "Vault file not found") and Open existing vault (welcome) show "Vaults on this phone" when app storage holds another vault | reg | automated | `specs/us-18-android-vault-access.e2e.ts` |
| 2 | Each row: the file name without `.fevlock` and the change time ("2h ago", "3d ago"), newest first | reg | automated | `specs/us-18-android-vault-access.e2e.ts` |
| 3 | Not listed: the remembered vault, `.bak` and `.tmp` files, a `.fevlock` file that is not a vault, a recovery copy | reg | automated | `specs/us-18-android-vault-access.e2e.ts` |
| 3 | The same rules, and the remembered vault under another path | — | lower-level | — |
| 4 | A chosen vault is remembered (path, vault id, file name as display name); the unlock screen shows it with the password field focused | reg | automated | `specs/us-18-android-vault-access.e2e.ts` |
| 5 | A chosen vault is saved in place with a `.bak` and no recovery copy; a recovery copy with its vault id is offered at the next unlock | reg | automated | `specs/us-18-android-vault-access.e2e.ts` |
| 6 | Browse files… opens the picker; the picked file is remembered by its `content://` address | reg | automated | `specs/us-18-android-vault-access.e2e.ts` |
| 7 | With no other vault in app storage, the picker opens at once | reg | automated | `specs/us-18-android-vault-access.e2e.ts` |
| 8 | Cancel and system back return to the unlock screen; the app stays in front; `config.json` unchanged | reg | automated | `specs/us-18-android-vault-access.e2e.ts` |
| 8 | The page holds back only while the list is shown | — | lower-level | — |
| 9 | No file in `vaults/` changes when a vault is chosen | reg | automated | `specs/us-18-android-vault-access.e2e.ts` |
| 10 | Save it here again on Android 9, where FevLock can still write the old address | save | automated | `specs/us-17-save-problems.e2e.ts` (API 28) |
| 11 | Android 10 and later, a file deleted by another app (FevLock keeps its permission, the address ends): the button reads Save it again…; the "create file" picker opens with the old file name | save | automated | `specs/us-18-android-vault-access.e2e.ts` (API 37) |
| 11 | Permission ended with the file (deleted in the Files app), or Save it here again failed → Save it again… from then on | — | lower-level | — |
| 12 | The new file holds the vault with its vault id; recovery copy first, the same version; Saved | save | automated | `specs/us-18-android-vault-access.e2e.ts` (API 37) |
| 13 | A lasting permission for the new file; `config.json` holds its address and name; the old address's permission is given back; later changes are saved there, and the vault opens from it after a restart | save | automated | `specs/us-18-android-vault-access.e2e.ts` (API 37) |
| 14 | Cancelling the picker writes nothing; the banner and Not saved stay | save | automated | `specs/us-18-android-vault-access.e2e.ts` (API 37) |
| 15 | Writing to the new file fails → the US-17 AC 1 flow | — | lower-level | — |
| 16 | The background lock waits while that picker is open | save | automated | `specs/us-18-android-vault-access.e2e.ts` (API 37) |

## Release build

Rules for the APK that goes to phones ([docs/android.md](../android.md), TD-03), checked by the
release gate on the x86_64 release build.

| Rule | What is checked | Suite | Status | Test |
|---|---|---|---|---|
| No network access | The APK requests no INTERNET permission; its permissions are exactly the allowed list | gate | automated | `specs/release-gate.gate.ts` |
| Not debuggable | The APK's manifest has no `debuggable` flag (debuggable builds turn FLAG_SECURE off) | gate | automated | `specs/release-gate.gate.ts` |
| No WebView debugging | No `webview_devtools_remote_<pid>` socket while the release build shows its page | gate | automated | `specs/release-gate.gate.ts` |

## Definition of Done (shared)

| Rule | What is checked on Android | Suite | Status | Test |
|---|---|---|---|---|
| No secrets in logs or files | After every test: no `CANARY-` (every test secret has it) in logcat since the test started, the app's folder with its WebView storage, or Downloads, as UTF-8 or UTF-16LE; a finding fails the run | all | automated | `support/secrets.ts` (every spec) |
| Every change saved at once | The oracle after add, edit, delete, undo, favorite and group changes | reg | automated | `specs/us-05-add-entry.e2e.ts`, `specs/us-07-edit-entry.e2e.ts`, `specs/us-08-delete-entry.e2e.ts`, `specs/us-12-groups.e2e.ts`, `specs/us-13-favorites.e2e.ts` |
| Security boundary (TD-03) | No stored password in the page (HTML and field values) or in any reply or event from the Rust side on the list, search results, details and edit form; after Reveal exactly that one password, in one reply; gone from the page after the details close | reg | automated | `specs/td-03-security-boundary.e2e.ts` |
