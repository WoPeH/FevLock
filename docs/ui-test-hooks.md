# UI test hooks

Stable hooks for UI automation (WebdriverIO, Playwright and similar). Select by `data-testid`;
the ids are part of the app's contract and only change together with this document.
Inputs also have real `<label>`s, errors use `role="alert"`, dialogs use `role="alertdialog"`,
and the list is a `listbox` of `option`s, so role/label queries work too.

Hooks are listed for: US-01 to US-13 and US-17 (desktop), the phone layout (US-16) and getting back to a
vault on Android (US-18). The Android E2E suite that uses these hooks is described in the
[test strategy](testing/test-strategy.md); terms are explained in the [glossary](glossary.md).

Most sections end with **End to end**: what the Android E2E suite covers there beyond the
component tests (which fake the Rust side), and what is desktop-only or checked by hand. The
full coverage per criterion is in [traceability.md](testing/traceability.md).

## Test data

```
cargo run -p fevlock-core --release --example make_test_vault -- <file> <count> <password> [seed] [--kdf=minimum|default|slow]
```

Writes a vault with `<count>` realistic entries in 4 groups (General, Work, Banking, Shopping):
about 10% favorites, some entries without username, password, website or notes, Unicode titles,
a few long notes, and modified times spread over two years. A few titles start with a
lower-case letter (eBay, iCloud). The same seed gives the same titles and data. By default it
uses the **minimum** KDF settings, so unlocking takes milliseconds; `--kdf=default` uses the
settings the app creates vaults with, and `--kdf=slow` (128 MiB, 10 passes) makes unlocking
take about a second on an emulator. Open it with **Open another vault**.

```
cargo run -p fevlock-core --example check_vault -- <file> <password> [--entries]
```

Opens a vault outside the app and prints one JSON line: vault id, name, entry, favorite and
group counts, sorted titles and a content hash (the same after a save that changed nothing),
or the open error (`NotFound`, `Io`, `NotAVault`, `NewerVersion`, `UnsupportedSettings`,
`WrongPassword`; exit code 1). `--entries` adds each entry's id, title, username, URL, group
name, favorite flag, notes, created and modified times, and whether it has a password; and
each group's id, name, whether it is the default group and how many entries it holds (empty
groups too). Passwords are never printed.

## Screens

Exactly one screen root is shown at a time (during a transition the old one fades out for up to 180 ms).

| `data-testid` | Screen |
|---------------|--------|
| `screen-welcome` | First start, no vault remembered (US-01 AC 1) |
| `screen-create` | Create a new vault (US-01) |
| `screen-unlock` | Unlock the remembered vault (US-02) |
| `screen-vault-missing` | The remembered vault file is gone (US-02 AC 4) |
| `screen-phone-vaults` | Android: "Vaults on this phone", before the picker (US-18 AC 1) |
| `screen-main` | The vault is open (US-14 layout) |

## Welcome

| `data-testid` | Element |
|---------------|---------|
| `welcome-create` | **Create new vault** button |
| `welcome-open` | **Open existing vault** button (opens the system file dialog) |
| `welcome-error` | Error after picking a file, e.g. "This file can't be opened as a FevLock vault" |

## Create vault

| `data-testid` | Element |
|---------------|---------|
| `create-name` | Vault name input (focused on open) |
| `create-path` | Chosen file name, or "No location chosen". The full path is in its `title` attribute |
| `create-choose-location` | **Choose…** button (opens the system save dialog) |
| `create-password` / `create-password-toggle` | Master password input / its eye button |
| `create-confirm` / `create-confirm-toggle` | Repeat password input / its eye button |
| `create-strength` | Strength meter. Attribute `data-strength` = `none` \| `Weak` \| `Fair` \| `Strong` (updates ~150 ms after typing) |
| `create-length-hint` | "At least 8 characters". The password input gets `aria-invalid="true"` when it is too short |
| `create-weak-warning` | Weak-password warning (Create stays enabled) |
| `create-mismatch` | "Passwords don't match" |
| `create-error` | Error from saving, e.g. disk full |
| `create-progress` | "Creating vault…" while the key is derived |
| `create-submit` | **Create** (disabled until the form is valid) |
| `create-cancel` | **Back** (Esc does the same) |
| `create-overwrite-dialog` | "Replace existing file?" dialog (US-01 AC 7) |
| `create-overwrite-confirm` / `create-overwrite-cancel` | Its **Replace** / **Cancel** buttons (Esc = Cancel) |

**End to end:** the real file is created and the app shows it on the next start (AC 8):
`specs/us-01-create-vault.e2e.ts`.

## Unlock

| `data-testid` | Element |
|---------------|---------|
| `unlock-vault-name` | The vault's name |
| `unlock-password` / `unlock-password-toggle` | Password input (focused on open) / eye button |
| `unlock-submit` | **Unlock** (Enter in the field does the same; disabled while empty or busy) |
| `unlock-progress` | "Unlocking…" while the key is derived (about 1 s; milliseconds for test vaults) |
| `unlock-error` | "Wrong master password" and the other open errors (US-02 AC 3–7) |
| `unlock-notice` | Error from **Open another vault**, or "The vault file changed and couldn't be reloaded…" |
| `unlock-open-other` | **Open another vault** |
| `unlock-create-new` | **Create new vault** |

After a wrong password, the field's wrapper has the class `shake` for 300 ms, and the field is empty and focused.

## Vault missing

| `data-testid` | Element |
|---------------|---------|
| `missing-path` | The path that was not found |
| `missing-open-other` | **Open another vault** |
| `missing-create-new` | **Create new vault** |
| `missing-save-recovery` | **Save recovery copy as…** (only when a recovery copy exists) |
| `missing-error` | Error from one of the actions |

## Vaults on this phone (Android, US-18)

Shown instead of the picker when app storage holds a vault other than the remembered one.
Back closes it, like **Cancel**.

| `data-testid` | Element |
|---------------|---------|
| `phone-vault-row` | One vault, newest first; `data-file-name` holds its file name in `vaults/` |
| `phone-vault-name` | In a row: the file name without `.fevlock` |
| `phone-vault-changed` | In a row: when the file was last changed ("3d ago") |
| `phone-vaults-browse` | **Browse files…**: the system picker |
| `phone-vaults-cancel` | **Cancel** |
| `phone-vaults-error` | Why a picked file could not be opened |

## Recovery dialog (after unlock, US-02 AC 11)

| `data-testid` | Element |
|---------------|---------|
| `recovery-dialog` | The dialog |
| `recovery-restore` | **Restore** / **Restore anyway** |
| `recovery-discard` | **Discard** |
| `recovery-save-copy` | **Save as a copy** (only when the vault changed since) |
| `recovery-dialog-error` | Error from the chosen action |

The message names the recovery copy's `saved_at` in the device's format: day and short month,
then the time as hh:mm ("8 Dec, 14:32").

**End to end:** a save that fails before a lock leaves a recovery copy, and the next unlock
offers to restore it (US-17 AC 4, `specs/us-17-save-problems.e2e.ts`); the dialog's three
cases (US-02 AC 11, `specs/us-02-unlock-vault.e2e.ts`).

## Main view: sidebar and status bar

| `data-testid` | Element |
|---------------|---------|
| `sidebar-all` | *All entries*. The active view has `aria-current="page"` |
| `sidebar-indicator` | The highlight behind the active item (US-15). It glides in 180 ms when the view changes; attribute `data-for` = the active item's test id, or its group id. Absent while the active group is being renamed. All entries, Favorites and the groups scroll together |
| `sidebar-favorites` | *Favorites* |
| `sidebar-favorites-count` | Number of favorites in the vault |
| `sidebar-group` | One per group, default group first, then A–Z; attributes `data-group-id`, `data-default`. Double-click renames; right-click opens the group menu |
| `sidebar-new-group` | **+ New group** below the groups |
| `group-name-input` | Inline name field for a new group or a rename |
| `group-name-error` | The name rule Rust rejected (`role="alert"`) |
| `sidebar-new-entry` | **+ New entry** (Ctrl+N does the same) |
| `sidebar-lock` | **Lock** (Ctrl+L does the same) |
| `list-title` | "All entries", "Favorites" or the group name; "Results" while a search is shown |
| `list-count` | Number of entries in the current view, or of search results |
| `statusbar-file` | Vault file name |
| `statusbar-count` | "0 entries" / "1 entry" / "1000 entries" (whole vault) |
| `statusbar-save-state` | "Saving…" / "✓ Saved" / "⚠ Not saved"; attribute `data-state` = `saving` \| `saved` \| `notSaved`. "Saving…" appears only if a save takes longer than 300 ms. Clickable when not saved |

## Main view on Android (US-16)

The same screen with the phone layout. `screen-main` has `data-layout="phone"`; there is
no sidebar and no status bar. Rows, search, details and the form keep their test ids.

| Test id | What it is |
|---|---|
| `list-title`, `list-count` | In the top app bar: the view's name and count, or "Groups" |
| `appbar-lock` | Lock, in the top app bar (AC 8) |
| `appbar-more` | The ⋮ menu: a bottom sheet (`context-menu`) with `menu-save-copy` (**Save a copy…**, AC 12) |
| `stored-here-banner` | "This vault is stored only on this phone…" after creating a vault, until dismissed or a copy is saved (AC 13): `stored-here-save-copy`, `stored-here-dismiss` |
| `appbar-back` | ← in the app bar while a group opened from the Groups tab is shown |
| `nav-all`, `nav-favorites`, `nav-groups` | The bottom bar; the active tab has `aria-current="page"` |
| `groups-screen` | The Groups tab: the group list (`sidebar-group` rows, `sidebar-new-group`). A tap opens the group (AC 2) |
| `fab-new-entry` | The + button; opens the add form as a full-screen sheet (AC 4) |
| `panel` | The full-screen details or form, `data-mode` as on desktop. Details slide in from the right, the add form comes up from the bottom |
| `detail-back` | ← on the details screen (instead of `detail-close`) |
| `detail-copy-username-large`, `detail-copy-password-large` | The large copy buttons on the details screen |
| `swipe-action` | The strip behind a row being swiped: `data-action="delete"` (left) or `"copy"` (right), `data-armed="true"` once letting go runs it (a third of the width, or a quick flick) |
| `context-menu` | After a long-press (500 ms, the finger moving under 10 px) on a row or a group: a bottom sheet, `data-sheet="true"`, heading `context-menu-title` (the entry title or group name). Same items as the right-click menu |

**Gestures** (AC 5, 6): swipe a row left to delete it (toast with Undo), right to copy
its password (the row slides back). A mostly vertical move scrolls instead. The tap that
ends a swipe or a long-press doesn't open the entry.

**Touch sizes** (AC 7): the Android app has `class="android"` on `<html>` and gets the touch
sizes whatever pointer the WebView reports (as `pointer: coarse` does on other platforms):
48 dp controls, and at least 48 × 48 dp touch areas (`--touch-target`) for smaller controls
such as the hearts, link buttons, the password eye and Generate, the length slider and the
toast buttons. Scrollbars are the system's overlay scrollbars.

**System back** (AC 3, AC 15) closes the top layer, in this order: a menu, the form
(the generator first if it is open; it asks "Discard changes?" if something changed, and
back on that dialog keeps editing), the details screen, the search, a group opened from
the Groups tab. On the plain list it leaves the app (it doesn't lock). While the soft
keyboard is open, the first back press only closes the keyboard.

How: `MainActivity` has one back handler, always on. With the keyboard open it hides
the keyboard. With a layer open (the page tells it through the `set_back_layers` command,
one call at a time) it sends the DOM event `fevlock-back` to `window`, and the page closes
the top layer. Otherwise it moves the app to the background (`moveTaskToBack`): Android's
default would finish the activity, and Tauri then ends the process and the open vault. No
browser history is used (Chromium skips history entries a page adds without a tap). The
list stays in place under the details screen, so back returns to the same scroll position.

## Entry list (US-04)

| `data-testid` | Element |
|---------------|---------|
| `entry-list` | The list (`role="listbox"`, focusable). Keyboard shortcuts work while it has focus |
| `entry-row` | A row (`role="option"`); attributes `data-entry-id`, `aria-selected` |
| `selection-highlight` | The selected row's background, one element behind the rows (US-15). It glides in 150 ms to a row less than a screen away (attribute `data-glide="true"`) and appears without gliding for Home/End, longer jumps, another view or a new search. It never changes while scrolling |
| `entry-avatar` | The letter avatar: the title's first letter in upper case; its inline `background` is `var(--avatar-1)` … `var(--avatar-8)`, picked from the title |
| `entry-title` / `entry-username` / `entry-domain` / `entry-modified` | Row parts. `entry-domain` is hidden on phones (no website column below 600 px). `entry-username` is absent when empty. In search results the matched text is wrapped in `<mark>`, so match on `textContent`, not on a single text node |
| `entry-favorite` | Heart button (US-13): "Add to favorites" / "Remove from favorites", `aria-pressed`, attribute `data-favorite` = `true` \| `false`. Clicking it does not select or open the row. A mouse click never takes focus from the list; a finger tap moves focus to the heart, as on any button, so a search field that kept focus after back closed the keyboard lets go of it (otherwise Android's WebView opens the keyboard again after the tap) |
| `list-empty` | "No entries yet" empty state |
| `list-add-entry` | **Add entry** in the empty state |

The list is **windowed**: only the rows in view (plus 8 above and below) are in the DOM.
To reach a row far down, scroll `entry-list` or use the keyboard (↓, PageDown, End); don't
expect all rows to exist. Rows are 52 px high.

A new or restored row gets the class `added` for about 1 s (highlight) and fades in. After
an add, delete, undo, rename or a favorite removed in *Favorites*, the rows on screen slide
to their new places in 200 ms. A row that goes collapses from the bottom and fades in the
same 200 ms (a copy with the class `ghost` and no test ids), in step with the rows below
closing the gap, so two rows never show in one spot. Nothing moves while scrolling.

**End to end:** the sort order after renaming an entry (US-07 AC 9,
`specs/us-07-edit-entry.e2e.ts`). Not automated: smooth scrolling with 1,000 entries (AC 7,
not checked; see the strategy, §12) and ↑/↓/Home/End/Enter (AC 5, desktop only).

## Favorites (US-13)

- The hearts in the list, the details panel and the menu all set the same flag. The heart
  changes at once; the vault is saved right after (`set_favorite`). If saving fails, the
  heart changes back and an error toast appears.
- Turning favorite **on** makes the heart "pop" (scale 1 → 1.35 → 1 in 250 ms, the icon
  only); turning it off does not. No pop with "reduce motion".
- In *Favorites*, a removed favorite leaves the list at once; the details panel stays on that
  entry, and its heart brings the row back.
- Quick clicks are sent one after another, so the last click is what is saved.
- A favorite is not an edit: the entry's modified time does not change.
- On touch screens (`pointer: coarse`) and always in the Android app (`html.android`), each
  heart has a 48 × 48 hit area.

**End to end:** the favorite survives lock and unlock (AC 4), and a removed favorite leaves
*Favorites* (AC 5): `specs/us-13-favorites.e2e.ts`. The animation is checked by hand.

## Search (US-11)

| `data-testid` | Element |
|---------------|---------|
| `search-input` | The search field above the list (`role="search"` around it). Ctrl+F focuses it and selects its text |
| `search-clear` | **×** in the field; present only while it has text |
| `search-empty` | "No entries match '<query>'" when a search finds nothing |

- The list filters as you type, with no delay. Results cover **all entries**, whatever the
  sidebar view; the view comes back when the search is cleared.
- In the field: `Esc` clears the search (and nothing else; with an empty field, `Esc` does
  what it does elsewhere), `↓` selects the first result and focuses the list.
- Clicking a sidebar item, or adding an entry, clears the search. Edits, deletes and undo
  keep it and run it again.
- Motion on a new query: rows that stay slide to their new place (200 ms), new ones fade in
  (150 ms), and ones that drop out collapse and fade (200 ms, as copies with the class
  `ghost` and no test ids). A new query starts at the top of the list; clearing the search scrolls the
  selected row into the middle.
- Search runs in Rust (`search_entries`): 1,000 entries take about 1 ms in a release build
  (`cargo test -p fevlock-core --release --test performance -- --ignored --nocapture`).

**End to end:** filtering over each field and every group, highlights, the empty state,
clearing, and that the query is never stored (AC 1–6, 8): `specs/us-11-search.e2e.ts`.
Not automated end to end: AC 10 (older results never replace newer ones) has lower-level
tests; AC 7 (results within 50 ms of a key press) is not checked (see the
[plan, phase 8](testing/android-e2e-plan.md#phase-8--performance-trends-optional-rejected)).

## Details panel (US-06)

| `data-testid` | Element |
|---------------|---------|
| `panel` | The right panel; attribute `data-mode` = `detail` \| `add` \| `edit` |
| `entry-detail` | Details; attribute `data-entry-id` |
| `detail-avatar` | The letter avatar, as `entry-avatar` |
| `detail-title` | Title |
| `detail-username` / `detail-copy-username` | Username / its copy button |
| `detail-password` / `detail-reveal` / `detail-copy-password` | Password (always 8 dots until revealed) / eye / copy |
| `detail-url` | Website (click opens the default browser; only http/https) |
| `detail-notes` | Notes |
| `detail-group` | Group name |
| `detail-created` / `detail-modified` | "Created …" / "Modified …" |
| `detail-favorite` | Heart button, like `entry-favorite` |
| `detail-edit` / `detail-delete` / `detail-close` | Header buttons |

Fields that are empty are not rendered; their wrappers are `detail-username-field`,
`detail-password-field`, `detail-url-field` and `detail-notes-field`.
Copy buttons, the large ones on the phone included, have `data-copied="true"` for about 1 s
after a copy (checkmark, US-09 AC 4).

**End to end:** the revealed password is hidden again when the details close (AC 4), and the
website opens in the browser (AC 5): `specs/us-06-view-entry.e2e.ts`.

## Add / edit form (US-05, US-07)

| `data-testid` | Element |
|---------------|---------|
| `entry-form` | The form; attribute `data-mode` = `add` \| `edit` |
| `form-title` | Title (focused on open; required) |
| `form-username` | Username |
| `form-password` | Password; attribute `data-state` = `unchanged` \| `set` |
| `form-password-hint` | "Unchanged" (edit mode, until the field is touched) |
| `form-password-toggle` | Eye. In the `unchanged` state it fetches the stored password and makes the field editable |
| `form-generate` | **Generate** (opens the generator) |
| `form-url` | Website |
| `form-notes` | Notes (multi-line) |
| `form-group` | Group `<select>`; option values are group ids |
| `form-save` | **Save** (disabled without a title) |
| `form-cancel` | **Cancel** (Esc does the same) |
| `form-progress` | "Saving…" while saving |
| `form-error` | Error from saving, e.g. "Title is required" |
| `form-discard-dialog` | "Discard changes?" (only when something changed) |
| `form-discard-confirm` / `form-discard-cancel` | **Discard** / **Keep editing** (Esc = Keep editing) |

**End to end:** after an edit that leaves the password untouched, the old password still
copies (US-07 AC 5); clearing a revealed password saves the entry with none (AC 6); saving
without changes does not write the file (AC 8): `specs/us-07-edit-entry.e2e.ts`.

## Password generator (US-10)

| `data-testid` | Element |
|---------------|---------|
| `generator` | The popover; on Android a bottom sheet (AC 1). Focus starts on the length slider |
| `generator-backdrop` | Android only: the dimmed form behind the sheet. A tap on it closes the sheet on the tap's click, and goes no further: nothing under the finger is touched |
| `generator-preview` | The generated password. Digits and symbols are in `<span class="digit">` / `<span class="symbol">` |
| `generator-length` / `generator-length-value` | Slider (8–64, default 20) / the number shown |
| `generator-upper` / `generator-lower` / `generator-digits` / `generator-symbols` | Character-set checkboxes (visually toggles). The last one that is on is `disabled` |
| `generator-regenerate` | **Regenerate** |
| `generator-use` | **Use password** (fills the field and closes) |
| `generator-error` | Error, should not happen with the UI's limits |

Esc, a click outside or, on Android, system back closes it. It starts from the defaults
every time (AC 7). The checkboxes are invisible: tap the toggle around them (their parent
`<label>`).

**End to end:** every generated password contains at least one character of each set that
is on (AC 6), over several samples: `specs/us-10-generate-password.e2e.ts`.

## Right-click menu (US-08 AC 1, US-12 AC 4)

| `data-testid` | Element |
|---------------|---------|
| `context-menu` | The menu (`role="menu"`; ↑/↓ move, Esc closes). A disabled item has `aria-disabled="true"`, can get focus and shows its hint under the label |
| `menu-copy-username` / `menu-copy-password` / `menu-favorite` / `menu-edit` / `menu-delete` | Items on a row. `menu-favorite` reads "Add to favorites" or "Remove from favorites" |
| `menu-rename-group` / `menu-delete-group` | Items on a group. For the default group `menu-delete-group` is disabled with the hint "The default group can't be deleted" |

## Groups (US-12)

| `data-testid` | Element |
|---------------|---------|
| `delete-group-dialog` | "Delete "<name>"?" with how many entries move to the default group |
| `delete-group-confirm` / `delete-group-cancel` | **Delete group** / **Cancel** (Esc = Cancel) |
| `drag-label` | The title label that follows the pointer while a row is dragged |

- The name field: `Enter` saves, `Esc` cancels (and does nothing else). Clicking away saves
  what was typed, or cancels if the field is empty or the name is unchanged. If Rust rejects
  the name on `Enter`, its message shows under the field and the field stays open; on
  clicking away it shows as an error toast instead and the field closes.
- Name rules (Rust, TD-04): spaces at both ends removed, 1–64 characters, unique ignoring case.
- A new group is selected at once, unless the add/edit form is open.
- Deleting: an empty group goes without asking; one with entries asks first. Its entries move
  to the default group, whole. If the deleted group was on screen, the default group is
  shown; the selection and the details panel stay. A toast says "Group deleted" or "Group
  deleted. N entries moved to <default group>".

**Dragging a row onto a group (AC 9, desktop):** press the left mouse button on a row (not
on its heart) and move more than 5 px; smaller moves stay a click. The row dims (class
`dragged`), `drag-label` follows the pointer, and the group under it gets the class
`drop-target` (never the entry's own group). Groups are found by the attribute
`data-drop-group` on `sidebar-group`. Releasing over a group moves the entry (`move_entry`,
saved at once, modified time updated) and shows "Moved to <group>"; in the old group's view
the row collapses out. Releasing anywhere else, `Esc` (which does nothing else) or leaving
the window cancels. A drag that ends on its own row does not open it. While that entry is
open in the edit form, a drop only says "Save or cancel the edit first".

Drags use mouse events, not HTML drag and drop, so automation must send real mouse
down/move/up (for example WebdriverIO `dragAndDrop` with intermediate moves, or Playwright
`mouse.down/move/up`), not synthetic `dragstart`/`drop` events.

**End to end:** new, renamed and deleted groups are checked in the saved file, and a deleted
group's entries move to the default group (AC 5): `specs/us-12-groups.e2e.ts`. Not
automated: dragging a row onto a group (AC 9, desktop only).

## Toasts (US-08, US-09)

| `data-testid` | Element |
|---------------|---------|
| `toast` | A toast; attribute `data-kind` = `undo` \| `copy` \| `error` \| `info` |
| `toast-message` | Its text, e.g. "Entry deleted", "Password copied — clears in 30s", "This entry has no username" |
| `toast-undo` | **Undo** (5 s after a delete) |
| `toast-dismiss` | × |
| `toast-bar` | The time bar along the bottom; it shrinks to nothing over the toast's time (a `scaleX` animation) |

One toast per kind: a new copy replaces the old copy toast, and a second delete replaces the
first "Undo" (that deletion is then final). The copy toast also goes away when Rust clears the
clipboard. While a dialog or bottom sheet is open (an element with `data-modal-backdrop` is in
the page), toasts are hidden (`visibility: hidden`) and come back when it closes. On Android,
toasts on the details sit at the bottom of the screen; elsewhere they sit above the height of
the bottom bar and the + button.

**End to end:** Undo works at 4 s and is gone at 6 s (US-08 AC 2–4,
`specs/us-08-delete-entry.e2e.ts`); the clipboard is empty 30 s after a copy, but text
copied afterwards is kept (US-09 AC 5, `specs/us-09-copy-to-clipboard.e2e.ts`). Not
automated: keeping a copied password out of the clipboard history (AC 7). It is checked by
hand: Win+V on Windows, the keyboard's clipboard preview on Android.

## Save problems (US-17)

| `data-testid` | Element |
|---------------|---------|
| `save-banner` | Banner above the list; attribute `data-kind` = `io` \| `missing` \| `conflict` |
| `save-banner-message` | The reason in plain words |
| `save-banner-retry` | **Retry** (`io`) |
| `save-banner-save-here` | **Save it here again** (`missing`, while the old address can be written) |
| `save-banner-save-again` | **Save it again…** (`missing`, Android, when the old address can no longer be written: opens the "create file" picker, US-18 AC 11) |
| `save-banner-resolve` | **Resolve…** (`conflict`, opens the dialog) |
| `save-banner-save-copy` | **Save a copy as…** (`io`, `missing`) |
| `save-banner-error` | Error from one of the actions |
| `conflict-dialog` | "This vault was changed outside FevLock" (opens by itself on a conflict) |
| `conflict-overwrite` / `conflict-save-copy` / `conflict-cancel` | **Overwrite with my version** / **Save my version as a copy** / **Cancel** |
| `external-change-banner` | "Vault changed outside FevLock" (checked when the window gets focus or the page is shown again, as on Android when the app comes back to the foreground; only with nothing unsaved) |
| `external-change-reload` / `external-change-dismiss` | **Reload** / × |
| `unsaved-dialog` | "Your changes aren't saved" before lock or close |
| `unsaved-save-copy` / `unsaved-anyway` / `unsaved-cancel` | **Save a copy as…** / **Lock anyway** or **Close anyway** / **Cancel** |

How to cause each problem:

| Problem | How |
|---------|-----|
| Write error (`io`) | Make the vault file read-only, then change an entry. Undo: clear read-only, **Retry** |
| Missing (`missing`) | Rename or delete the vault file while it is open, then change an entry |
| Conflict (`conflict`) | Copy `<vault>.bak` over the vault file while it is open, then change an entry |
| Outside change | Same as conflict, but don't change anything: click another window, then back |

**End to end:** each row of the table above, including that **Cancel** in the conflict dialog
leaves the file untouched (AC 6) and that every file a test touches holds a complete vault
afterwards (AC 9): `specs/us-17-save-problems.e2e.ts`.

## Keyboard

| Keys | Effect | When |
|------|--------|------|
| `Ctrl+N` | New entry | Vault open |
| `Ctrl+F` | Focus the search field and select its text | Vault open |
| `Ctrl+E` | Edit the selected entry | Focus not in a text field |
| `Ctrl+B` | Copy username | Entry list has focus |
| `Ctrl+C` | Copy password | Entry list has focus and no text is selected; otherwise normal copy |
| `Ctrl+L` | Lock | Vault open |
| `↑` `↓` `PageUp` `PageDown` `Home` `End` | Move the selection | Entry list has focus |
| `↑` `↓` `Home` `End` | Move to another view and show it | A sidebar view has focus |
| `↓` | Select the first result and focus the list | Search field has focus |
| `Enter` | Open details / submit the focused form | |
| `Esc` | While dragging a row: cancel the drag. In the search field with text: clear the search. In a group name field: cancel it. Otherwise: close menu → close generator → cancel form → close panel → clear the search; Cancel in dialogs; Back on the create screen | |
| F5, Ctrl+R, Ctrl+P, Ctrl +/−/0, Ctrl+wheel, right-click outside rows | Do nothing (webview defaults are off) | |

Shortcuts other than Esc do nothing while a dialog is open, and Tab / Shift+Tab stay inside
the dialog.

**Tab order in the main view (US-14 AC 5):** the active view in the sidebar (one Tab stop
for All entries, Favorites and the groups) → + New group → + New entry → Lock → search field
(and × when it has text) → save banner buttons, if shown → entry list → details panel or
form → the status bar's save state, when it can be clicked. Hearts in rows are left out on
purpose (Tab would stop on every row); use the details-panel heart or the right-click menu.

- **Sidebar:** with a view focused, `↑`/`↓` move to the previous/next view and show it,
  `Home`/`End` to the first/last; the item scrolls into sight. Only the active view has
  `tabindex="0"`; the views carry the attribute `data-nav-item`.
- **Focus marks:** every focused control shows a ring; in the sidebar it is drawn inside the
  item. The entry list shows keyboard focus as a thin ring on the selected row (on
  `selection-highlight`), not around the whole list; with nothing selected, a thin ring
  marks the list. Mouse clicks don't show these rings.

## Settings that help testing

- **Faster auto-lock (debug builds only):** set `FEVLOCK_IDLE_SECS=10` before starting the app; the vault then locks after 10 s without input instead of 5 min. On Android the variable is read when the APK is built; the AutoQA build (`npm run android:e2e`) uses 60 s.
- **Devtools (debug builds only):** set `FEVLOCK_DEVTOOLS=1`.
- **Clean start:** delete `%APPDATA%\io.github.wopeh.fevlock\config.json` to get the welcome screen again.
- **Recovery copies** live in `%APPDATA%\io.github.wopeh.fevlock\recovery\<vault id>.fevlock`.
- New vaults use Argon2id with 64 MiB / t=3 / p=1, so creating and unlocking take a moment; wait for the `*-progress` element to disappear. Vaults from `make_test_vault` unlock instantly unless made with `--kdf=default` or `--kdf=slow`.
- The clipboard is cleared 30 s after a copy (not configurable).
