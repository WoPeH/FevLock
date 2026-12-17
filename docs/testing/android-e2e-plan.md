# Android E2E plan (AutoQA)

The work items of the Android E2E suite, in order, with their status. The approach is in
[test-strategy.md](test-strategy.md), and the coverage of each criterion in
[traceability.md](traceability.md).

**Status (2026-12-16):** phases 0–7 and US-18 complete: 152 end-to-end tests and 6
release-gate tests; 12 defects logged and fixed (§2).

Each phase is reviewed before it is committed.

**How to read this plan.** The work was done in phases (§2), most of them split into smaller
parts (3a, 3b, …). The notes under each part record what was built, what was found and the test
results at that time, so the figures grow from part to part. IDs used in the notes:

| ID | Meaning |
|---|---|
| SP1–SP7 | Spikes: short experiments that checked a risky technique works before any test depended on it (§3) |
| T1–T5 | Testability tasks: changes to the app that make it easier to test (§4) |
| D-01–D-12 | Defects (bugs) logged during the test work, from the end of part 3d on; all fixed, each with a regression test ([defects.md](defects.md)) |
| I-01, I-02 | Improvements: gaps in the stories found while testing; they became story US-18 |
| US-NN AC n | User story NN, acceptance criterion n ([user stories](../user-stories/README.md)) |
| TD-01–TD-04 | Technical decisions ([technical-decisions.md](../technical-decisions.md)) |

Other terms are explained in the [glossary](../glossary.md).

---

## 1. Decisions (2026-12-12)

| # | Topic | Decision |
|---|---|---|
| 1 | Tools | Appium (UiAutomator2) + WebdriverIO + TypeScript + Mocha |
| 2 | Execution | Local Windows machine with an emulator; GitHub Actions for smoke on push and runs by hand (phase 7) |
| 3 | APKs | Debug e2e APK with the UI bundled and test hooks, for UI tests; release APK for the release gate only |
| 4 | Devices | AVDs `fevlock-e2e` (API 37, 360 dp) and `fevlock-e2e-api28` (API 28), both for the full suite; manual checks on a physical phone. Devices are selected by adb serial |
| 5 | Test data | `make_test_vault` with fixed seeds, committed fixtures, canary secrets |
| 6 | Location | Code in `autoqa/`, documents in `docs/testing/`; both committed |
| 7 | Reporting | Spec + JUnit XML; screenshot, page source and logcat on failure in `autoqa/.artifacts/` |
| 8 | App changes | Testability changes in the app are approved (tasks T1–T5) |
| 9 | Minimum WebView | Android System WebView 105 or newer is a platform requirement (TD-04). The API 28 AVD runs WebView 105, the supported minimum; the API 37 AVD covers current WebView versions |

## 2. Phases

The E2E tests column is the size of the suite when the phase ended; the 6 release-gate tests
are counted apart.

| Phase | Deliverable | E2E tests | Defects fixed | Status |
|---|---|---|---|---|
| 0 | AVDs, Appium installed, spikes SP1–SP6 completed | — | — | done |
| 1 | AutoQA skeleton: one passing test, failure evidence | 1 | — | done |
| 2 | Testability tasks T1–T4, seeding helpers, screen objects, `@smoke` | 19 | — | done |
| 3 | Regression for US-01…US-13 | 91 | D-01 | done |
| 4 | `@android-platform` | 116 | D-02 to D-06 | done |
| 5 | `@save-problems` (US-17) | 139 | D-07 to D-12 | done |
| 6 | Release gate, secret scans, traceability complete | 141, and the 6 gate tests | — | done |
| 7 | CI on GitHub Actions | 141 | — | done |
| US-18 | Get back to a vault on Android: the app change and its tests | 152 | — | done |
| 8 (optional) | Performance trends | — | — | rejected |

**Final totals:** 152 end-to-end tests and 6 release-gate tests; 12 defects logged and fixed
(D-01 to D-12, listed in [defects.md](defects.md)), plus 7 earlier fixes in part 3d that came
before the list; 2 improvements (I-01, I-02), which became US-18.

### Phase 0 — Setup and spikes

- [x] Install the Appium server and the UiAutomator2 driver; verify with `appium driver doctor uiautomator2` (Appium 4.1.0, UiAutomator2 10.8.3; no required fixes).
- [x] Create AVD `fevlock-e2e`: API 37, x86_64, custom hardware profile 1080 × 2400 at 480 dpi (Google Play image, WebView 145). Since 4b both AVDs show a navigation bar, as phones do (`hw.mainKeys = no` in the AVD's `config.ini`).
- [x] Create AVD `fevlock-e2e-api28`: API 28, x86_64, Google Play image (ships WebView 69; see decision 9).
- [x] Install WebView 105.0.5195.136 on `fevlock-e2e-api28` (Chromedriver 137+ cannot automate Android 9; see SP1). Method: verify the APK's signing certificate against `/system/app/WebViewStub` (SHA-256 `6faf3c41…6fe5`), `cmd webviewupdate enable-redundant-packages`, `adb install`, `pm enable com.google.android.webview`, `cmd webviewupdate set-webview-implementation com.google.android.webview`. The APK is kept outside git. Since 7b: `npm run autoqa:webview -- api28 <APK>`.
- [x] SP1 (§3).
- [x] SP2–SP6 (§3).

**Exit:** every spike has a recorded result in §3.

### Phase 1 — AutoQA skeleton

- [x] `autoqa/` npm workspace: `package.json`, `tsconfig.json`, `wdio.conf.ts`; root scripts `npm run autoqa`, `autoqa:setup` (UiAutomator2 driver into `autoqa/.appium/`), `autoqa:emulator -- [stop] api37|api28`. WebdriverIO's Appium service starts and stops Appium; Appium is pinned in `autoqa/package.json`.
- [x] Configuration from the environment: `AUTOQA_DEVICE`, `AUTOQA_APK`, `AUTOQA_APP_ID`, `AUTOQA_SCREENSHOTS`, `AUTOQA_ALLOWED_SERIALS`, `AUTOQA_APPIUM_PORT`.
- [x] Data-safety check before the first test: emulators must have an AVD name starting with `fevlock-e2e`; physical devices must be in `AUTOQA_ALLOWED_SERIALS`. The check throws `SevereServiceError`, since WebdriverIO only logs other errors from `onPrepare` and starts the tests.
- [x] APK install when the device has no install of the exact APK file (size and modification time, stamped in `/data/local/tmp`).
- [x] `support/adb.ts`: shell, install, push, push into app storage, `run-as`, `screencap`, logcat since a mark.
- [x] `support/contexts.ts`: wait for and switch to the WebView; native context; `inNative()`.
- [x] `support/app.ts`: `startFresh()` (force-stop, `pm clear`, `mobile: activateApp`), called in each spec's `beforeEach` (WebdriverIO's `beforeTest` runs after `beforeEach`, too late for seeding).
- [x] `afterTest` evidence in `autoqa/.artifacts/<run>/<test>/`: screenshot, `webview.html`, `native.xml`, `logcat.txt`; Appium log and JUnit XML per run.
- [x] First test: `US-01 AC1: first start shows the welcome screen`; passes on API 37 and API 28 (about 3 s per test once the Chromedriver is cached).
- [x] `autoqa/README.md`: prerequisites, running, variables, data safety, evidence, layout.

**Exit:** one command runs the test green; a deliberately failing assertion produces a
screenshot, page source and logcat in `.artifacts/`.

### Phase 2 — Testability, seeding, smoke

App tasks T1–T4 (§4).

- [x] `support/vault.ts`: build the Rust tools before each run, `testVault(count, seed)` (`make_test_vault`, once per run), `checkVault` (`check_vault`), `pullAppFile` (`adb exec-out run-as … cat`, byte-exact on API 28 and 37), `deviceSha256`.
- [x] `support/app.ts`: `startFresh({ launch })` (leaves the WebView context first, then force-stop and `pm clear`), `seedVault`, `readAppConfig`, `pushToDownloads` (with the media scan per API level), `clearDownloads`. `support/picker.ts` (open from Downloads, save as, cancel) and `support/gestures.ts` (native swipe and long-press) from SP2 and SP4.
- [x] `toWebview()` waits until the page answers a script: after an app restart Appium can still be reconnecting to the new page.
- [x] Screen objects in `support/screens/`: welcome, create, unlock, main (phone layout), entryList, details, entryForm, toast.
- [x] First tests on them: US-02 AC 1–3 and AC 5–8 (the six bad files through the picker), on API 37 and API 28.
- [x] `@smoke`: 13 independent tests covering the main path (design rules 1 and 6): welcome screen; create a vault (empty list, file in `vaults/`, oracle); created vault remembered after a restart; one-time banner; unlock name and focus, right and wrong password; lock in the app bar; list home with search and bottom navigation; FAB add sheet; save a new entry (details, sorted place, oracle); details and system back at the same scroll position; swipe left and Undo (oracle hash). Reveal and the large copy buttons are regression tests (US-06 AC 4, US-09).
- [x] Area tags on each story's `describe` (strategy §8); `npm run autoqa:smoke`, `npm run autoqa:quick`; the root `autoqa` scripts pass arguments through to WebdriverIO.
- [x] Smoke passes on both AVDs: about 1.5 min on each; the full suite (19 tests) about 2 min on API 37 and 1.5 min on API 28.
- [x] Appium's WebView detail collection is off (`ensureWebviewsHavePages`, `enableWebviewDetailsCollection`): its `dumpsys activity cao` deadlocked `system_server` on API 37 (a watchdog restart and an emulator reboot during runs; none in 6 full runs since).

### Phase 3 — Regression US-01…US-13

The `reg` rows of [traceability.md](traceability.md) for US-01 to US-13, one spec per story
(`specs/us-NN-<story>.e2e.ts`), in five parts. `plat`, `save` and `gate` rows belong to
phases 4–6; US-11 AC 8 (query not stored) to phase 6.

- [x] **3a — create, unlock, browse:** US-01 AC 5–7, US-02 AC 10, US-04 AC 1–3 and 6.
  - `make_test_vault --kdf=minimum|default|slow` and two lower-case titles (eBay, iCloud); `check_vault --entries`; `vaultEntries()`, `testVault(count, { seed, kdf })`, `sha256File()`, `entryList.allRows()` (reads the whole windowed list).
  - `entry-avatar` test id on the row avatar (T5).
  - Run summary: a `Tests:` line with the totals from the JUnit files after WebdriverIO's `Spec Files:` line.
  - 27 tests pass on API 37 (×2) and API 28: about 3 min each.
- [x] **3b — add, details, copy:** US-05 AC 3, 5, 6; US-06 AC 2–4, 6; US-09 AC 1, 3, 4.
  - `support/clipboard.ts` (`readClipboard`, `writeClipboard`), `support/times.ts` (the documented time formats, computed on the device), `closeKeyboard()` (a back press while the soft keyboard is open only closes the keyboard), `entryList.scrollTo()` (`open()` scrolls to a row not in the DOM), screen objects for the generator and the discard dialog.
  - Test ids `detail-avatar` and `toast-bar`; `data-copied` on the large copy buttons (T5).
  - 38 tests pass on API 37 and API 28 (twice each): 4.5–5.5 min a run.
- [x] **3c — edit, delete:** US-07 AC 1–10; US-08 AC 1, 2, 4.
  - `copiedBy()` (what an action put on the clipboard), `contextMenu` screen object, `entryForm.groupName()`.
  - Timed toasts: `toast.watch()` / `toast.age()` time a toast with the page's clock from its appearance; `tapPoint()` / `tapAt()` tap natively at a point measured before the wait. A WebDriver click on the toast took 0.7–1.3 s to land (on API 37, more with the emulator window open), which pushed the "Undo at 4 s" tap past the 5 s; native taps land at 3.9–4.0 s. Appium's log has timestamps (`logTimestamp`).
  - Passwords are compared through the clipboard (Rust copies them), so the page never has to hold them.
  - 53 tests pass on API 37 and API 28 (twice each): 8–8.5 min a run on API 37, 6.5 min on API 28.
- [x] **3d — generator, search:** US-10 AC 1–7; US-11 AC 1–6, 8.
  - `generator` screen object: `toggle(set)` (the visible label), `dragLength()` (a finger drag on the slider, `dragAcross()`), `nextPassword()`. `main.openGroup()`, `waitForKeyboard()`.
  - `check_vault --entries` reports the notes text, so search results are compared with the expected set computed from the vault file. Each field is proved with a query that some entry matches only through that field (`queryOnlyIn()`).
  - AC 8 greps the app's folder (`run-as`) and logcat for the query. adbd logs shell commands, so the grep pattern is spelled so it doesn't contain the query.
  - Fixed in the app during this part, before the defect list was started (so not numbered):
    - The generator was not a bottom sheet on phones (US-10 AC 1).
    - With the keyboard open, Back cleared the search instead of closing the keyboard (Android 13+, when typed after the keyboard opened; test in `us-16-android-layout.e2e.ts`).
    - Found on the phone after the sheet fix: a slow tap on the dimmed form closed the sheet as the finger went down, and the finger's release then reached the form under it. The backdrop now takes the whole tap (`pressAt()`: a press held for a given time).
    - Found on the phone: after Back closed only part of a layer (the generator, or "Discard changes?"), the next Back left the app. Back worked through browser-history entries, and Chromium skips entries that a page adds without a tap. While a layer is open, Back now goes from `MainActivity` to the page as an event (`set_back_layers`); US-16 AC 3 and AC 15 tests added.
    - The AC 15 test found that Back on the list ended the app process (Android finished the activity, and Tauri then exits), so the open vault was closed. `MainActivity` now moves the app to the background instead.
    - Found on the phone: with the keyboard open, every field in the edit form got narrower. In Chromium the app's styled scrollbars take layout width, and the form only scrolls while the keyboard is open. Styled scrollbars are now for mouse users only (`pointer: fine`); touch screens keep the overlay scrollbars, and for mouse devices the form keeps room for the scrollbar (`scrollbar-gutter: stable`).
    - The test for that found that on Android 9 the page was not resized for the keyboard at all, so the keyboard covered the bottom of the form. Before Android 11 the keyboard's size reaches the app's insets listener only with `windowSoftInputMode="adjustResize"`, which is now set. The API 28 emulator reports a mouse (`pointer: fine`), not a touchscreen.
  - Edge-swipe back can't be injected on the emulator (`adb input swipe` and W3C touch actions from the edge do nothing); tests use the back key, which reaches the app through the same callback on Android 13+.
  - 76 tests. The full run before the fixes (71 tests then: 9 min on API 37, 7.5 min on API 28) failed only on the two defects. After the fixes: the full suite passes on API 37 (11.5 min); on API 28 the specs the fixes touch (US-01, 02, 03, 05, 06, 07, 10, 11, 16) pass.
- [x] **3e — groups, favorites:** US-12 AC 1–8 (AC 7 with US-16 AC 2); US-13 AC 1, 3–5; defect D-01.
  - `check_vault --entries` also lists the groups (`groupList`: name, default flag, entry count; empty groups too), so new, renamed and deleted groups are checked in the saved file. The order on the Groups tab (AC 2) is compared with the rule worked out in the test, not taken from the app: `make_test_vault` stores the groups as General, Work, Banking, Shopping, and a new lower-case group ("cards") must sort ignoring case.
  - `groups` screen object (`shown()`, `openMenu()`, `enterName()`), `entryList.heart()`, `entryForm.chooseGroup()`: taps the Group field and picks the name in the list Android shows for it (a native dialog with `CheckedTextView` items), as a finger does.
  - The name field opens empty or with the old name selected; `enterName()` types over it. `setValue()` clears first, and WebDriver's clear moves focus out of the field afterwards, which closes it before anything is typed.
  - D-01 fixed: after a search and back, a tap on a row's heart opened the keyboard. The new test failed on the emulator before the fix, which confirmed the cause: the heart cancelled `pointerdown` for every pointer, so the search field kept focus, and Android's WebView shows the keyboard after a tap while a text field has focus. The heart now cancels it for the mouse only (focus stays in the list for its keys); a finger tap moves focus as on any button. Vitest test for the pointer types; regression test in `us-13-favorites.e2e.ts`.
  - Seen on API 28 only: a long-press on the Groups tab sometimes never reached the page (no pointer event; `adb shell input swipe` lost it too), and `longPress()` sent it once more. The cause, a Play Store window over the app after boot, was found in 4a.
  - The Definition of Done row "every change saved at once" is now covered: the oracle is checked after add, edit, delete, undo, favorite and group changes.
  - 91 tests. US-12 and US-13 pass on API 37 and API 28 (at least twice each); the specs the shared changes reach pass (US-04, 07, 08, 09, 16 on API 28; US-07, 08 on API 37).
- [x] Traceability updated (`planned` → `automated`, with the spec) as tests are added.

**Finding (3a):** on API 37 (WebView 145) the page draws no frame for about 0.9 s after an
unlock, before the rows appear: a long animation frame with no script attributed to it, with
or without WebDriver commands running. On API 28 (WebView 105) the longest gap is about 0.2 s.
On a Samsung Galaxy S23 FE (release build, 1,000 entries, default KDF) no pause is visible
and scrolling and search are smooth: treated as an emulator effect.

### Phase 4 — Android platform

The `plat` rows of [traceability.md](traceability.md), in three parts. Timers run for their
real durations: the 30 s background lock and clipboard clear, and the e2e APK's 60 s idle
lock. These tests are tagged `@slow`; `npm run autoqa:quick` leaves them out. System back on
the list (US-16 AC 15) was covered in 3d.

- [x] **4a — lifecycle, clipboard:** US-03 AC 2–5 and 7; US-09 AC 5–6. Android tests sit in a nested `describe('on Android @android-platform')` in the story's spec.
  - `support/app.ts`: `pressHome()` (returns when Home was pressed), `returnToApp()` (`mobile: activateApp`), `appInForeground()` (`mobile: queryAppState`), `pauseUntil(since, ms)`. `support/gestures.ts`: `tap()`, a native tap that returns when it was sent.
  - Idle lock (AC 2): a touch at 40 s; the vault is still open 55 s after the touch and locked by 67 s after it.
  - Background lock (AC 3): 20 s in the background, back in the app: still open; 35 s: unlock screen. Unsaved form input is gone after the lock (AC 4).
  - Clipboard: at 25 s it still holds the password, by 34 s it is empty: in the foreground, and with the app still in the background when it is read (US-09 AC 6, US-03 AC 7). A lock clears it at once. Something copied after FevLock's copy is kept, by the timer and by a lock. The app treats a copy within 2 s of its own as an echo of it, so the test copies 2.5 s later; a control run with the copy 0.3 s later failed, so the test can fail.
  - Finding (API 28 Google Play image): after boot the Google app reports Google Play services out of date and starts a Play Store window. The window stays on top of FevLock, blank or not drawn, holds focus and takes every touch (`dumpsys input`: focus on `com.android.vending/…UnauthenticatedMainActivity`, with a "Splash Screen com.android.vending" window over the app). In a probe started right after boot every tap in 36 s was lost. This was also the cause of the lost touches in 3e. `autoqa:emulator` now turns the Google app off after boot (`pm disable-user`; Android saves the setting about 10 s later, so the script waits 15 s the first time) and closes the Play Store. `tap()` and `longPress()` check that the page saw the finger go down; when it did not, the test fails and names the focused window, instead of sending the touch again. The API 37 image has the Google app too; the script turns it off there as well.
  - 99 tests. US-03 and US-09 pass on API 28 right after two fresh boots and on API 37 twice (about 6 min for the two specs on either AVD); US-08 and US-12 (long-press menus) pass on both. `autoqa:quick` runs 6 of the 12 tests in these two specs in about 1 min.
- [x] **4b — gestures, layout, motion, links:** US-16 AC 5–7 and 16; US-13 AC 6; US-15 AC 4; US-06 AC 5; defects D-02 to D-06.
  - Environment: both AVDs now show a navigation bar (`hw.mainKeys = no`): three buttons on API 28, gesture navigation on API 37. `swipe()` starts 15 % inside the element: with gesture navigation a swipe from the screen's edge is Android's back gesture, and UiAutomator2 starts at the edge of the area it is given. Before a gesture the helpers scroll a row to the middle of the list and wait until the target is still and nothing covers its centre (a details screen still sliding away after Back took a swipe once); `swipe()` now also checks that the page saw the finger go down. The run start puts back the display settings tests change: animation scales and a simulated cutout (`support/display.ts`).
  - Test tooling (`support/commands.ts`, installed in `wdio.conf.ts`):
    - Visibility: WebdriverIO's `isDisplayed()` passes `visibilityProperty`/`opacityProperty` to `Element.checkVisibility()`. WebView 105 knows only the older names, `checkVisibilityCSS`/`checkOpacity`, and ignores the new ones, so on API 28 an element with `visibility: hidden` counted as displayed (found by the D-03 test; the probe read `hidden` in CSS and `true` from `isDisplayed()`). Both names are now passed.
    - Clicks: a WebDriver click now first waits (up to 2 s) until its element is still and, when on screen, not covered, the same check the native gestures make. On API 28 a Generate click sent about 40 ms after + landed during the add form's 260 ms slide and did nothing (US-10 setup, twice in four runs). After 2 s the click is sent anyway, so a covered element still fails, with WebDriver's message naming what is on top.
  - Touch targets (`support/layout.ts`, `touchTargets()`): each control on screen is hit-tested outward from its centre with `elementFromPoint`, so an area enlarged by a pseudo-element counts and a neighbour that takes part of it does not. The screen's left and right edges count as part of the area; the WebView's top and bottom, which border the system bars, do not. Controls only partly on screen, with their 48 dp square partly scrolled out of a list (added in 4c), or under the floating + button or a toast, are skipped. A control under 48 dp is reported with its position and what ends its area on each side. Each screen is measured once no control has moved between two frames. Two tests measure 16 screens and layers: welcome, create, unlock; list, ⋮ menu, row menu, details (top and end), edit form (top and end), generator, "Discard changes?", Groups, group menu, delete-group dialog, Undo toast. `widerThanScreen()` lists elements that stick out at the sides of the 360 dp screen.
  - System bars: Appium's `getSystemBars()` compared with the WebView's native bounds; the most common colour of each bar's area in a raw `screencap` is the page's background colour. Cutout: Developer options' tall cutout (`cmd overlay`), then the WebView starts below the cutout (API 37: the safe inset in `dumpsys window displays`; API 28: the cutout's bounds in `dumpsys display`). On API 37, with the cutout turned off again the status bar keeps the cutout's height (144 px instead of 72) until the display configuration changes, which moved the list down in later tests; turning it off now also changes the density for a moment and back. API 28 gives the status bar its height back by itself.
  - Remove animations: the three animation scales at 0 and a restart: `prefers-reduced-motion` matches, the heart's pop (`Element.animate`) does not start and the + button has no transition. The same steps with the scales at 1 are the control.
  - Website: the tap starts a VIEW intent from FevLock's uid for the entry's address, handled by another app (logcat `START u0` shows the address up to its host and the app). That app is then force-stopped; FevLock still shows the details. Which app opens web addresses is the device's choice: Chrome on both AVDs, but on API 28, for some minutes after boot, the Setup Wizard re-enables its components (logcat: "Enabling all components"), and its web dialog has an http/https filter at priority 5 that takes the address instead.
  - D-02 fixed: on the API 28 emulator (WebView 105) the page reports `pointer: fine` (its input device also claims a stylus and a trackball), and every touch size depended on `pointer: coarse`: the search field was 32 dp high, the hearts' touch area 24 × 24 dp, and desktop scrollbars took 10 dp of the list's width. The Android app now has `<html class="android">`, which gets the touch sizes. WebView 145 on API 37 reports `pointer: coarse`.
  - D-03 fixed: the 30 s copy toast was drawn over bottom sheets, so after "Copy username" the reopened row menu's "Copy password" lay under it (found by the AC 6 test: WebDriver refused the click). The details and form screen is a stacking context of its own, so z-index could not put toasts under the form's sheets; toasts are now hidden while a dialog or sheet backdrop (`data-modal-backdrop`) is in the page. Regression test in `us-16-android-layout.e2e.ts`.
  - D-04 fixed: touch areas under 48 dp, on API 37 too: the unlock screen's two links (28 dp high), the website link (32), the password eye (28 × 28) and Generate (28 high), the length slider (16 high), and Undo (28 high) and × (28 × 28) on toasts. A `--touch-target` token (0 with a mouse, 48 dp on touch screens and in the Android app) sets their smallest size; with a mouse nothing changes.
  - D-05 fixed: on the details screen the copy toast sat as high as on the list (above the bottom bar and the + button, which the details don't have). On API 28's 360 × 728 dp window (three-button navigation) the "Username copied" toast covered the large "Copy password" button (found by US-09 AC 1: WebDriver refused the click). Toasts on the details now sit at the bottom of the screen. Regression test in `us-16-android-layout.e2e.ts`: with the toast shown, a tap at the centre of each button and link on the details lands on it, at the top and at the end of the details.
  - D-06 fixed: on API 28 (WebView 105), with the keyboard open and the entry form scrolled, the form jumped back up (196 to 93 px) the moment the field being typed in lost focus. A tap on Save or Cancel takes that focus (a finger: after it lifts, just before the click; WebDriver's click: as it presses), so the click landed on whatever had moved under the point and did nothing (found by US-05 AC 5–6, US-06 AC 2 and US-07 AC 8–10: WebDriver's click went to the form; a probe with a finger swipe and a native tap lost 3 of 3 saves; a bare `blur()` makes the same jump). During a press (until its click, at most 1 s) the form now keeps the scroll it had when the finger went down. Regression test in `us-16-android-layout.e2e.ts` (finger swipe to Save, native tap); it fails on the build without the fix.
  - `MainShellPhone.test.ts` had no `generate_password` in its fake backend, so the generator threw after a test: an unhandled error Vitest reports beside the passing tests. Added.
  - 110 tests. API 37: 109 of 110 in a full run; the one failure (US-07 AC 4: the eye click after Edit did nothing; evidence kept in the run's folder) did not come back in 8 probe rounds or two more runs of US-07 (10 of 10 each), so it is unexplained. API 28: the last full run passed 107 of 110; two failures came from test checks made while something was still moving, fixed in the tests; the third (a heart 46.5 dp high after a delete) was put down to the toast, but its cause was found in 4c. Then US-05 and US-16 passed (6 of 6, 17 of 17). UI unit tests 280 of 280.
- [x] **4c — pickers:** open an existing vault, saves written to it; Save a copy (US-16 AC 11–13, US-02 AC 9). A phone restart is checked by hand only (owner's decision): no test reboots the emulator or stands in for a reboot.
  - `support/picker.ts`: `saveToDownloads()` goes to Downloads through the roots list before it types the name. On both AVDs the "create file" picker opens in Downloads, but it opens where it was used last. "Downloads" is also the text of the folder path at the top, so the roots item is chosen by its id (`android:id/title`). `cancelPicker()` waits until DocumentsUI is in front: a Back sent earlier reaches FevLock, and back on the list puts the app in the background (AC 15).
  - `support/app.ts`: `downloadsVaults()`, `pullFromDownloads()` (`adb pull`), `persistedPermission()`. `dumpsys activity permissions` lists the app's grant for the picked file's address with `persisted=0x3` (read and write), in the same format on API 28 and 37.
  - Open existing vault (AC 11): until the first unlock the unlock screen shows the file's name, then the vault's own name. `config.json` holds the `content://` address, the file name and the vault id; app storage holds no vault.
  - Saving into the picked file (AC 11, TD-02 B): after a delete the file in Downloads opens with `check_vault`, has 19 entries and the same vault id, and is shorter than before, so a provider that ignored truncation would leave a broken file.
  - Save a copy (AC 12): the copy's `check_vault` report equals the vault's except for the vault id; a later delete changes the vault and leaves the copy byte-identical. Back in the picker makes no file and shows no toast (checked after 1 s). The banner's **Save a copy** (AC 13) saves a copy and removes the banner.
  - Open another vault (US-02 AC 9): after an unlock and a lock, the unlock screen shows the picked vault; the vault in app storage is unchanged. The way back to that vault is missing: improvement I-01 in [defects.md](defects.md).
  - Touch targets (4b test): after the swipe-delete, the list can stop with its top row partly under the list's top edge (the search field). That row's heart showed in full, but its 48 dp area reached under the edge, so it measured 40.5 or 46.5 dp high: on API 28, 4 failures in 6 runs of that test. In 4b this failure was put down to the toast; the toast rule stays, but it did not cause it. Controls whose 48 dp square is partly scrolled out are now skipped like controls partly off screen. A probe on both AVDs showed the rule skips nothing at the usual scroll positions (all 16 screens), and only the cut-off hearts when the list stops there (2 of 4 runs).
  - 116 tests. US-02 and US-16 in full: API 37 33 of 33; API 28 32 of 33, the failure being the touch-target case above. After that fix the two touch-target tests passed on both AVDs, and 4 more runs on API 28 passed. UI unchanged in 4c.

### Phase 5 — Save problems (US-17)

The `save` rows of [traceability.md](traceability.md), with US-02 AC 4 and 11 and US-03 AC 8, in
three parts. US-17 tests are in `specs/us-17-save-problems.e2e.ts`, the US-02 ones in its spec.
Faults are caused from outside the app (`support/faults.ts`): the `vaults/` folder in app storage
made read-only (SP5) for write errors; a picker file in Downloads removed (`rm`) or rewritten in
place (`cat` into the same file, SP7) for missing files and outside changes. Each test ends by
checking with `check_vault` which complete version every vault file it touched holds (AC 9).

- [x] **5a — write errors, Lock:** US-17 AC 1–3; spike SP7; defect D-07.
  - `support/faults.ts`: `vaultFolderReadOnly()`, `vaultFolderFiles()`, `recoveryCopies()`. `saveProblems` screen object: the save banner, the conflict dialog, the outside-change banner and "Your changes aren't saved".
  - Write error: the added entry stays in the list and the banner shows "The vault could not be saved: <reason>" with Retry and Save a copy as…; the file in app storage is the seeded version, and nothing is left beside it. Retry once the folder is writable saves. A second change while the save still fails keeps the problem and the old file; the first change after the cause is gone saves the whole vault (the added entry and both favorites).
  - Save a copy as…: leaving the picker makes no file and the problem stays. The copy opens with `check_vault`, holds the change, has a new vault id, is the remembered vault with a lasting read/write permission, and takes the next change; the file in app storage stays the seeded version.
  - Lock with unsaved changes: the question with its three buttons. Cancel keeps the vault open; Lock anyway locks, writes no recovery copy, and the change is gone after the next unlock; Save a copy as… (the question stays when the picker is left) saves the copy and locks, and after an app restart the copy is the vault on the unlock screen, with the change.
  - A write error on a picker file cannot be caused from adb on API 37 without removing the file (SP7); it is covered by the Rust test with a refused write.
  - D-07 fixed: the "create file" picker gave FevLock only a passing permission for the new file. After Save a copy as… (and "Save my version as a copy", "Save recovery copy as…") FevLock worked on the copy, but after the next lock or app restart it showed "Vault file not found" for it (found by the AC 1 and AC 3 tests: persisted permission 0, then the "Vault file not found" screen instead of the unlock screen). These three now take a lasting permission (`createDocument` with `keep`), as Open existing vault does; a backup copy (US-16 AC 12) takes none.
  - 123 tests. US-17 passes on API 37 and API 28 (twice each after the fix); US-02 and the US-16 picker tests (AC 11–13), which use the changed Kotlin code, pass on both.
- [x] **5b — file deleted or changed outside FevLock:** US-17 AC 5–7; US-02 AC 4 and 8; defects D-08 to D-10.
  - `support/faults.ts`: `removeFromDownloads()` (`rm`, as a file manager deletes), `rewriteInDownloads()` (`cat` into the same file, as a sync app writes), `removeAppFile()`. `support/app.ts`: `startWithPickedVault()` (Open existing vault through the picker; the US-16 picker tests use it too). `vaultMissing` screen object.
  - Deleted (AC 5): a change shows "The vault file was moved or deleted" with Save it here again and Save a copy as…, and no file appears in Downloads; Save a copy as… writes the vault with the change to a new file that FevLock goes on with. Save it here again writes the file again on API 28; on API 37 that test is skipped: the picked address ends with the file, and the banner stays (improvement I-02).
  - Changed outside (AC 6): FevLock saves a change, the older version is then written into the file, and the next change opens the dialog by itself. Cancel: the file stays byte-identical to the outside version, and the banner shows the conflict with Resolve…, which asks again. Overwrite with my version: the file holds both changes, with the same vault id. Save my version as a copy: the copy holds both changes, has a new vault id and is the remembered vault; the changed file is untouched.
  - Outside change with nothing unsaved (AC 7): Home and back show "Vault changed outside FevLock". Reload shows that version (the first change is gone) and writes nothing; the next change saves over it without a conflict. A file the vault's key cannot open (another vault, with its own salt): Reload locks, the unlock screen explains, and unlocking opens the new file.
  - US-02 AC 4: a picked file deleted while locked, then an app restart: "Vault file not found" with the file's name, Open another vault, Create new vault and Save recovery copy as… (a picker file keeps a recovery copy). Nothing is written in Downloads (AC 8). The recovery copy saved through the picker is the remembered vault and holds the last change. A vault file in app storage that is gone: the same screen with the path, without Save recovery copy as….
  - A lost permission without a deletion cannot be caused from adb (it would need root). On API 37 deleting the file takes the permission away, so the deletion tests go through the same "no permission left" path.
  - D-08 fixed: the outside-change check ran only on the page's window `focus`, which Android's WebView does not fire when the app returns to the foreground (SP7), so the banner never showed (the AC 7 tests failed on both AVDs). It now also runs on `visibilitychange` when the page is shown again. Vitest test (fails without the fix).
  - D-09 fixed: on Android 10 and later deleting a picked file takes FevLock's permissions for it away, so the next save's read was refused, and the banner showed a write error ("no permission to write there") with Retry instead of "moved or deleted" (the AC 5 test failed on API 37). A refused read or write while FevLock holds no permission for the file at all now counts as a missing file.
  - D-10 fixed: on Android 9 the start-up check only asked for the picked file's name, which the system gives for a path whether a file is there or not, so a deleted file got the unlock screen, and Unlock said "Vault file not found" without Save recovery copy as… (the US-02 AC 4 test failed on API 28). The check now opens the file as well.
  - 132 tests. On the build without the fixes the new tests failed exactly where the defects are (AC 7 on both AVDs, AC 5 on API 37, US-02 AC 4 on API 28); with the fixes they pass twice on each AVD. US-02, US-03, US-09, US-16 and US-17, the specs that leave the app and come back or use picked files, pass on both: API 37 60 of 61 (the API 28-only test skipped), API 28 61 of 61. UI unit tests 281 of 281.
- [x] **5c — recovery copies:** US-17 AC 4 and 9; US-02 AC 11; US-03 AC 8; defects D-11 and D-12.
  - `recoveryDialog` screen object; `recoveryCopyOf()` in `support/faults.ts`; `savedTodayPattern()` in `support/times.ts`; `BACKGROUND_LOCK_MS` moved to `support/app.ts`.
  - Background lock with unsaved changes (AC 4, `@slow`; app storage, `vaults/` read-only, 35 s away): with the folder writable again while the app is away, the save tried before the lock works and no recovery copy is written. With the folder still read-only, the recovery copy holds the change and the vault file the old version; once the folder is writable, the next unlock asks "Restore unsaved changes?", and Restore saves the change and deletes the copy. Both are checked while the app is still in the background, so the files show what the background lock did. The idle lock takes the same path (Rust test).
  - Recovery copies (US-02 AC 11), with a picked file, whose every save writes its recovery copy first: the same version asks nothing. The version FevLock opened, written back into the file while the vault is locked, makes the other two cases. After one saved change the copy is the file's next version, which is also the state a failed picker write leaves: "Restore unsaved changes from <date, time>?" (today's date in the phone's format). Restore writes it to the file, and the next unlock asks nothing; Discard leaves the file as it is and deletes the copy. After two saved changes the file changed since: Restore anyway writes the copy over the file; Save as a copy writes it to a new file with a new vault id, which FevLock goes on with, and the picked file stays as it is. Leaving the picker keeps the question. Discard runs the same code in both cases and is tested once.
  - US-03 AC 8 is covered by the US-17 AC 3 and 4 tests. US-17 AC 9: every US-17 test ends by checking which complete version each file it touched holds; a save interrupted midway is covered by the Rust tests.
  - D-11 fixed: Discard kept a picked file's recovery copy (TD-02 kept it as the safety net), so the question came back at every unlock until the next save (the Discard test failed on both AVDs). The copy is now kept only after a Restore of a picked file, whose save has just written it again. TD-02 updated; Rust test (fails without the fix).
  - D-12 fixed: after Restore, Restore anyway or Save as a copy the list kept the entries it had loaded from the vault file before the choice, while the count showed the restored vault; it caught up only on the next change or view (the Restore and Save as a copy tests failed on both AVDs). The list now loads again after the choice, on desktop too. UI unit test (fails without the fix).
  - 139 tests. On the build without the fixes the new tests failed exactly where the defects are (5 of 7 on both AVDs); with the fixes all 7 pass on both. US-02, US-03, US-04 and US-17 in full: API 37 43 of 44 (the API 28-only test skipped), API 28 44 of 44. UI unit tests 281 of 281.

### Phase 6 — Release gate, secrets, traceability

In two parts: 6a checks the release build, 6b adds checks on the e2e APK.

- [x] **6a — release gate:** US-03 AC 6, US-16 AC 9 and 14, US-15 AC 5 (recorded); the "Release build" rules in traceability.md.
  - `npm run android:gate` builds the release build for x86_64, per ABI (`apk/gate/fevlock-release-x86_64.apk`), so the ARM phone APK stays as it is. `npm run autoqa:gate` runs `specs/*.gate.ts` with `wdio.gate.conf.ts`. The gate refuses physical devices: the release build has the application id of FevLock installed for real use.
  - The APK file (`aapt2`, `support/gate.ts`): the requested permissions are exactly the allowed list (no INTERNET); no `debuggable`; `allowBackup` and `fullBackupContent` false; the data extraction rules as decided in TD-04. Release builds shorten resource paths (`res/4j.xml`), so the rules file is found through the resource table.
  - The installed build: `SECURE` in the activity window's flags (`dumpsys window windows`; flag names on API 28 and 37); no `webview_devtools_remote_<pid>` socket in `/proc/net/unix` while the page shows; cold start to the welcome screen, found in the accessibility tree. UiAutomator2 keeps an accessibility connection, so the WebView exposes the page there; a one-off `uiautomator dump` shows an empty WebView.
  - Cold start, median of 3, in `cold-start-<serial>.json` and the console: API 37 first frame 308–591 ms, welcome screen 1.9–2.5 s; API 28 343–364 ms, 1.8–1.9 s (two runs each). The welcome time is measured on the computer and includes adb and polling.
  - Checked against the debug build: its APK requests INTERNET and ACCESS_LOCAL_NETWORK and is debuggable; its window has no `SECURE` flag; its process has a DevTools socket.
  - 6 gate tests (145 tests in all); they pass on API 37 and API 28, twice each, in 21 s a run.
- [x] **6b — secrets and the security boundary:** the Definition of Done rows "No secrets in logs or files" and "Security boundary (TD-03)". US-11 AC 8 (the search query is not stored) was automated in phase 3.
  - Secret scan (`support/secrets.ts`), run by `wdio.conf.ts` after every test, including one whose `beforeEach` failed: logcat since the test's start mark, the app's folder (`run-as … tar`) and `/sdcard/Download` (`tar`) are pulled to the computer and searched for `CANARY-` as UTF-8 and UTF-16LE. Findings are reported once each, with the first test that shows them, under `Secret scan:` and in `junit/secret-scan.xml`; `onComplete` then throws, so the run exits with 1. The logcat buffer is set to 8 MiB. `make_test_vault` entry passwords are now canaries (`CANARY-1a2b3c4d-7`).
  - Checked against planted canaries (a log line, an app file, a UTF-16LE file under a path over 100 characters, a file in Downloads): all reported, run failed.
  - TD-03 (`specs/td-03-security-boundary.e2e.ts`, `@security`; `support/boundary.ts`): Tauri's `invoke` is read-only, but every reply and event reaches the page through the Map `__TAURI_INTERNALS__.callbacks`; wrapping its `get` records them from the unlock on. On the list, search results, details and edit form, no canary is in the page's HTML, its field values or any reply. After Reveal the password is in the page and in exactly one reply; after the details close it is gone from the page.
  - The first full run found one canary on API 37: the US-11 AC 8 test's own `grep` on the device, which adbd logs (API 28 does not log shell commands). That test now searches with the scan, on the computer.
  - 141 e2e tests (147 with the release gate). Full runs: API 37 140 passed and 1 skipped (the API 28-only test) in 35:51; API 28 141 of 141 in 32:32. The scans took 42 s per full run (0.3 s a test on average, median 0.23–0.26 s). After the US-11 change, US-11 passes on both with no finding.
- [x] No `planned` rows remain in [traceability.md](traceability.md).

### Phase 7 — CI

In two parts: 7a runs AutoQA on GitHub Actions on API 37, 7b adds API 28 and the release gate.
No scheduled runs: smoke on push, everything else by hand.

- [x] **7a — workflow:** `.github/workflows/android-e2e.yml`, usage in the AutoQA README.
  - Push (unless only docs or Markdown changed): `@smoke` on API 37; a newer push cancels the older push run. By hand: a run form with API levels, the suite (Smoke only, Full regression, areas), Skip `@slow` and a title filter, turned into a Mocha grep by `scripts/ci-plan.ts` (`AUTOQA_GREP`).
  - Jobs: Plan; Build (e2e APK and vault tools once, as an artifact; Cargo, Gradle and npm caches); Test per API level (emulator and image from `sdkmanager`, AVD from the new `npm run autoqa:avd`, boot, `npm run autoqa`). The emulator is the desktop's: same image and hardware profile.
  - Results: `scripts/ci-summary.ts` writes totals, failed tests with their messages and the secret scan to the run's page; `autoqa/.artifacts/` is attached for 14 days.
  - Safety: read-only token, actions pinned to commits, no `pull_request` trigger, no secrets, job time limits.
  - Found on the runners: `avdmanager` writes the AVD's `.ini` under `$XDG_CONFIG_HOME/.android/avd`, where the emulator does not look (`ANDROID_AVD_HOME` does not change it), so `autoqa:avd` writes it. `upload-artifact` skips hidden folders such as `.artifacts` unless told otherwise. The image install takes about 50 s, so it is not cached.
  - The runner (2 vCPUs while the repository was private) is slow: WebDriver commands take 2–6 times as long as on the desktop, and are slowest in the first minutes after boot.
    - The US-08 AC 3 smoke test spent Undo's 5 s on checks and missed it (7 s). It now taps Undo right after the swipe and checks afterwards, with the list count recorded by the page (`main.recordCounts()`). Even so, the tap cannot be made reliably fast there: a native tap found through the accessibility tree took 6.7 s on the runner while Chromium rebuilt the page's tree.
    - Tests that depend on the emulator's speed are tagged `@timing`: US-08 AC 3 and the two AC 4 timing tests, and the 7 that failed in a full regression on the runner (US-02 AC 10, frame gaps of 1,033 ms against 400; US-08 AC 1–2, Undo gone; US-09 AC 4, the 1 s checkmark; US-09 AC 5, the "before 30 s" check came after 30 s; D-03, more than 30 s of steps inside the copy toast; US-16 AC 12 and 13, the 3 s "Copy saved" toast read after the picker). Push runs leave them out, and so does the run form unless the box is unticked.
    - In two runs System UI or the launcher stopped responding, and the "isn't responding" dialog took the native input (system back, the swipe) of the two smoke tests that use it; WebDriver clicks inside the page still worked. Hiding error dialogs (`hide_error_dialogs`) was tried and dropped: Android then ends a stuck app instead, and it ended FevLock during its first, slow start (more than 5 s to its first focus event). `ro.hw_timeout_multiplier`, which lengthens Android's limits on slow devices, cannot be set on the emulator (`-prop` takes `qemu.*` only). Now `startFresh()` taps Wait (`android:id/aerr_wait`) when the dialog has focus, as a person would; a dialog whose app responds again closes by itself. Checked on API 37 with the e2e app stopped by `kill -STOP` during a session.
  - Times: a push run takes 16–19 min (for example Plan 9 s, Build 5:52 with warm caches, emulator and image 1:20, boot 1:26, 12 smoke tests 6:41), about 18–20 runner minutes as GitHub counts them. A full regression with `@slow` but without the first three `@timing` tests: 138 tests in 1:43:22 (35:51 on the desktop, 2.9 times as long), the whole run 1:55, about 116 runner minutes; 130 passed, 1 skipped (API 28 only), and the 7 that failed are now `@timing` too.
- [x] **7b — API 28 and the release gate:** WebView 105 for the API 28 AVD from a release asset in a private repository, read with a read-only token kept as a secret, its signing certificate checked before install; a release gate option in the run form.
  - `npm run autoqa:webview -- api28 <APK>` (`scripts/webview.ts`, also for local setup): `aapt2` reads the package (`com.google.android.webview`), the version (105.0.5195.136) and the native code (x86_64); `apksigner` verifies the signature, which must have one signer, Google's WebView certificate (`6faf3c41…6fe5`, the certificate of the system's WebViewStub). Then the install as in phase 0. A device that already uses this WebView is left as it is.
  - The e2e and gate runs check the device's WebView before the first test (`dumpsys webviewupdate`, 105 or newer). On WebView 69 every test used to fail on its own timeout; the run now stops in 2 s and names the fix.
  - Checked on the API 28 AVD with the update removed (`adb uninstall com.google.android.webview`, back to WebView 69): the run stopped before the first test; WebView 138, a copy re-signed with another key, a copy with one byte changed and the e2e APK were refused, each with its reason; the genuine APK installed in 7 s; then smoke 13 of 13 and the gate 6 of 6. On API 37 the check reads WebView 145; the gate and US-01 pass.
  - Workflow: run form options API 28 and "Release gate too". API 28's Test job downloads the APK from the release `webview-105.0.5195.136` of the private repository `fevlock-ci-assets` with the secret `WEBVIEW_APK_TOKEN` (fine-grained token, Contents read-only on that repository), given to that step only, and installs it after boot. Plan stops a run with API 28 ticked when the secret is missing. With the release gate, Build also makes the x86_64 release APK (signed with the runner's debug key) and each Test job runs `npm run autoqa:gate` after the tests, with a summary of its own.
  - First runner run (API 37, smoke and the gate): US-06 AC 1 and the gate's 3 checks of the installed build failed, all under "Pixel Launcher isn't responding". `startFresh()` had tapped Wait 8 s before US-06's system back, but the launcher stayed stuck and Android showed the dialog again, which took the back press; the gate has no `startFresh()`. The Wait check now runs inside `inNative()`, before every native action, and in the gate's wait for the welcome screen, and it logs Android's reason (`dumpsys activity lastanr`). Checked with a throwaway spec that stops the e2e app (`kill -STOP`): the dialog showed, `inNative()` tapped Wait and the action ran with the app in focus. The check takes about 0.1 s per native action (0.12 s on API 28); smoke and the gate pass on both AVDs, US-16 (22 tests) on API 37.
  - Second runner run (API 37, smoke and the gate): 12 of 12 and 6 of 6, 24 min (the release APK build 7:40, the gate 48 s).
  - API 28 on the runner: the download with the token worked.
    - The signer check failed twice: the runner's newer `apksigner` writes `V3.0 Signer: certificate SHA-256 digest:` instead of `Signer #1 certificate SHA-256 digest:`. The check now reads every certificate line except Google Play's source stamp, and shows `apksigner`'s output when it fails.
    - Then 14 of 16 tests failed with `adb … ETIMEDOUT` in `pm clear`. Android 9 compiles some apps again a minute or more after boot (BackgroundDexOptService's post-boot job; here the Play Store, Dialer and Play services) and holds the package manager meanwhile. On the runner's fresh emulator that took more than 6 min, during the tests. Reproduced on a temporary fresh API 28 AVD (2 cores): the job compiled for 18 s, then `pm clear` took 0.16 s. `cmd package bg-dexopt-job` was no help: it recompiles every app (2.5 min on the desktop) and ends in a SecurityException. `autoqa:emulator` now starts the post-boot job (`cmd jobscheduler run -f android 801`) and waits until it has left the job list; 17 s on the desktop's API 28 AVD, after which smoke took 1:38 instead of 2:19. API 37 has no such job.
  - Third API 28 run: the post-boot compile finished in 57 s, but 22 tests failed the same way. The device log shows the Play Store installing updates of about a dozen Google apps (Play services, YouTube, Messages, Calendar, Chrome and others) during the tests, after a broadcast had started it again; each install holds the package manager. Closing it after boot (`am force-stop`) did not last. `autoqa:emulator` now turns the Play Store off with the Google app (`pm disable-user`). On the desktop: API 28 smoke 13 of 13 (1:51), the gate 6 of 6, US-16 22 of 22; API 37 smoke 13 of 13, the gate 6 of 6.
  - On Windows the emulator's QEMU program opened a terminal window on top of everything: the detached emulator has no console, so its console child gets a new one, and hiding the emulator's own window (`windowsHide`) does not reach it. `autoqa:emulator` now starts the emulator through `cmd.exe` in a console without a window; QEMU inherits it, and the emulator outlives the script. Checked by listing the visible windows before and after a boot (with `--window` only the emulator's window appears) and with an emulator that quits at once (still reported, with the end of its log).
  - Fourth API 28 run: smoke 12 of 12, 15 min 41 s in all. The Test job took 11:46: boot 127 s, the post-boot compile 87 s, WebView 105 installed in 28 s, the tests 6 min.
  - Fifth API 28 run, smoke and the gate: 12 of 12 and 6 of 6, 19 min 14 s in all. Build took 10 min with the release APK; the Test job 9 min (boot 76 s, the post-boot compile 44 s, the tests 4 min, the gate 35 s).
- [x] **Full runs on the public runners:** the repository became public on 2026-12-16; its runners have 4 vCPUs instead of 2.
  - Times: a push run takes 8:48 (Build 2:22 with warm caches, emulator and image 1:22, boot 0:57, 12 smoke tests 3:25), half the private runner's 16–19 min. A full regression on both API levels with `@slow`, `@timing` and the release gate took 1:08:33 in all: Build 6:14 (the release APK 3:46), the tests 58:46 on API 37 and 49:44 on API 28, side by side, and the gate 27 s on each.
  - Results of that run: API 37 149 passed, 1 skipped (US-17 AC 5, for Android 9 only), 2 failed; API 28 148 passed, 3 skipped (the three US-18 tests for Android 10 and later), 1 failed; the gate 6 of 6 on both; no canary found. The 3 failures were `@timing` tests whose own steps were slower than the app's timer:
    - US-08 AC 4, Undo at 4 s, on both: `tapPoint()` looked up the WebView in Android's view tree after the toast appeared. UiAutomator2 waits for the screen to be still, and the toast's moving bar made that lookup take 1.7 s on API 37 and 2.6 s on API 28 instead of 0.2–0.4 s, so the tap landed after 6 s. The WebView's place is now taken before the swipe (`tapPoint(el, origin)`).
    - US-09 AC 4, the 1 s checkmark, on API 37: the click returned after 1 s, and the first attribute read came 1 s later, after the checkmark had gone. The test now reads only what the page's own observer recorded.
  - Runs of the 10 `@timing` tests alone, on both API levels, found more of the same kind:
    - US-08 AC 3: a WebDriver click on Undo took 3.9 s, and the toast went during it. It is now a native tap, aimed as in AC 4.
    - D-03 on API 28: `entryList.row()` read every row's title in turn, 0.3–0.4 s a read while the 30 s copy toast's bar moved, about 20 s in all, and the toast was gone when the test looked for it again. `row()` now finds the row in one XPath query, which every spec that finds a row by its title uses.
    - US-02 AC 10 measures frame gaps while the key is derived: 517–783 ms against 400 on the runners. It measures the machine, so it stays `@timing`.
    - After these fixes a full regression on API 28 passed all 152 tests (149 passed, 3 skipped), `@timing` included. On slower runners (the secret scan took 0.8 s a test instead of 0.5), swipes and long-presses on API 28 still missed their timers in runs of the `@timing` tests alone: a swipe that reached the page but deleted nothing (US-08 AC 4), a long-press target still moving (D-03). `@timing` tests stay out of CI runs by default.
  - API 37 boots: on the runners Android 17's adb daemon restarts as boot completes; the emulator's own commands right after boot fail with "device offline", then "not found", in every boot seen. The first command after `sys.boot_completed` fell into that gap in 3 of 7 boots and ended the job before the tests. `autoqa:emulator` now counts the boot once adb has answered for 10 s in a row, and says when adb lost the device.
  - Full regressions on both API levels with the form's defaults (`@timing` left out, the release gate on), after these fixes:
    - The first: API 37 141 passed, 1 skipped; API 28 138 passed, 3 skipped, 1 failed. D-06's swipe on API 28 scrolled the form about 150 px short of Save; it passed in both earlier full runs. The test now swipes again while Save is off screen, up to three swipes, as a person does.
    - The second, on the fix: API 37 141 passed, 1 skipped; API 28 139 passed, 3 skipped; the gate 6 of 6 on both; no canary found. It took 1:00:27: Build 6:27 (the release APK 3:57), the tests 50:50 on API 37 and 43:53 on API 28, and the gate 27 s on each.
    - All 9 API 37 boots after the boot fix succeeded, in 43–62 s. In one of them adb dropped 52 s in, after the boot was seen; the wait held on until adb came back, and that push run's 12 smoke tests passed.

### US-18 — Get back to a vault on Android

A story added after phase 7: it resolves improvements I-01 and I-02. The app change and its
tests go together, in two parts.

- [x] **18a — Vaults on this phone (AC 1–9):** on Android, **Open another vault** and **Open existing vault** first list the vaults in app storage other than the remembered one; with none, the picker opens as before.
  - App: `phone_vaults` lists the `.fevlock` files in `vaults/` with a valid header, newest first by the file's change time; the remembered vault is compared by its resolved path (`/data/data/<app>` is `/data/user/0/<app>`). `choose_phone_vault` takes a file name, only one from that list, and remembers it as a picked file is remembered. `PhoneVaults.svelte` catches Back while it is shown (`set_back_layers`), so Back returns to the previous screen.
  - Tests: `specs/us-18-android-vault-access.e2e.ts`, 8 tests on both AVDs (1:14 each). Vaults are placed in `vaults/` with `run-as`, with a backup, a temporary file, a file that is not a vault and a recovery copy that must not be listed; `setChangedAgo()` sets a file's change time with `touch -t` in the device's local time (API 28's `touch` has no `-d @seconds`). AC 5 makes the recovery copy from the vault's own saves: the saved version goes to `recovery/`, the `.bak` back in place.
  - `toggleHeart()` moved from the US-17 spec to `entryList`. US-02 and US-17 pass on both AVDs.
- [x] **18b — Save it again… (AC 10–16):** on Android 10 and later, the banner for a deleted picker file offers **Save it again…**, the "create file" picker with the old name; the vault keeps its vault id.
  - App: for a missing picker file, **Save it here again** is offered only while the old address can be written: FevLock holds its write permission and the provider still answers for the address (`canRewriteDocument`). Once a Save it here again has failed, the banner offers **Save it again…** from then on. `save_again_as` opens the "create file" picker with the old name (and the old address as `EXTRA_INITIAL_URI`) and writes the vault with its own vault id: recovery copy first, then the file, read back. On success FevLock goes on with the new file and gives back the old address's permission; a failed write shows the US-17 AC 1 banner, keeps the old file and gives back the new file's permission.
  - Finding: Android 10 and later end FevLock's permission when the file is deleted in the Files app (SP7), but not when another app deletes it by its path (`rm` in the tests): the permission stays for an address that no longer exists. Checking the permission alone showed Save it here again for a file FevLock could not write; the provider check fixes it, and the wording of US-18 AC 11 now says the address ends with the file.
  - Tests: 3 tests in `specs/us-18-android-vault-access.e2e.ts` on API 37 (AC 11–14 and 16; skipped on API 28, where the US-17 AC 5 test covers AC 10). The US-17 AC 5 test checks Save it again… on API 29 and later. `createFileName()` reads the name the "create file" picker suggests. AC 15 and the Files-app case are covered by unit tests.
  - Finding: a file saved through the "create file" picker into Downloads also gets an entry in Android's download list, which outlives the file; the picker then showed a later file of the same name as that old entry, twice after two runs. `clearDownloads()` now clears the download list too (`pm clear com.android.providers.downloads`), and the picker helpers choose the Downloads root by its id.
  - Results: API 37, US-18 11 of 11 (2:57), US-17 15 of 15, US-16 22 of 22, US-02 18 of 18; API 28, US-18 8 of 8 (1:18, the three tests above skipped), US-17 16 of 16, US-16 22 of 22, US-02 18 of 18. `src-tauri` Rust tests 76 of 76 and clippy clean; UI 296 tests, svelte-check clean.

### Phase 8 — Performance trends (optional, rejected)

- [ ] Search latency with 1,000 entries from WebView performance marks (US-11 AC 7).
- [ ] Frame timing while scrolling via `dumpsys gfxinfo` (US-04 AC 7, US-15 AC 1).
- [ ] Cold-start trend (US-15 AC 5). Emulator figures are tracked as trends, not pass/fail.

**Rejected (2026-12-17).** A trend shows a change in the app only when the
machine stays the same from run to run, and in CI it does not:

- GitHub's runners differ from run to run. In the full runs of 2026-12-17 the same tests took
  44–51 min on API 37, and the secret scan, the same work in every run, took 0.42–0.80 s a
  test on API 28. A slower app would be lost in the difference between runners.
- The emulator draws frames in software (`-gpu swiftshader_indirect`), so frame timing
  measures the computer's CPU, not a phone's GPU. US-02 AC 10's frame-gap check measured
  517–783 ms on the runners, against 400 ms, and passes on a desktop PC.
- The criteria (60 fps, search under 50 ms, cold start within 2 s) are about a phone, which
  CI cannot reach for free. With no scheduled runs, a trend would also have few points.

These criteria stay `manual` in the [traceability matrix](traceability.md). The release gate
records the emulator's cold-start times in each run without judging them (US-15 AC 5).

## 3. Spikes

| # | Subject | Method | Result |
|---|---|---|---|
| SP1 | WebView automation: Appium context switch and `data-testid` lookup on API 37 and API 28 | Session with the debug APK; contexts listed and switched; `screen-welcome` located; Chromedriver autodownload | **API 37: works.** Contexts `NATIVE_APP` and `WEBVIEW_io.github.wopeh.fevlock`; `screen-welcome`, `welcome-create` and `welcome-open` found; Chromedriver 145 downloaded once; switching takes 1.7 s once cached. **API 28 with WebView 69: fails.** The UI never starts (empty app root, confirmed through the DevTools port), and Chromedriver 2.44 is no longer compatible with Appium 4. **API 28 with WebView 138: fails.** Chromedriver 137+ checks the app with `pm path --user cur`, which Android 9 does not support, so it reports the app as not installed; Chromedriver ≤ 136 does not use the flag. **API 28 with WebView 105: works.** Same elements found; Chromedriver 105.0.5195.52; switching takes 2.1 s once cached |
| SP2 | System "open" and "create file" pickers driven from tests | Native context: navigation to Downloads, file selection, new file saved; both API levels | **Works on API 37 and API 28.** Open: `welcome-open` starts DocumentsUI (`com.google.android.documentsui` on API 37, `com.android.documentsui` on API 28); the file is selected by its text. Files pushed by adb are listed after a media scan (`content call --uri content://media --method scan_volume --arg external_primary` on API 29+, a `MEDIA_SCANNER_SCAN_FILE` broadcast on API 28); when the file is not listed, "Show roots" → "Downloads" shows it. The config stores the `content://` URI and `fileName`; the persisted URI permission is read/write; after an app restart the unlock screen shows the picked vault. Create: "Save a copy…" opens the picker with the current file name; the name is entered in the `EditText` and saved with `android:id/button1` (a Button on API 37, a TextView on API 28); the copy is a valid vault with a new vault id |
| SP3 | Clipboard content read from tests | Appium `getClipboard` on API 37 and API 28; paste into FevLock's search field as the alternative | **Works on API 37 and API 28.** `getClipboard('plaintext')` returns the copied password; pasting into `search-input` (`KEYCODE_PASTE` in the native context) returns it as well. 32–33 s after the copy the clipboard is empty and the copy toast is gone |
| SP4 | Swipe and long-press on a row | W3C pointer actions in the WebView context; native gestures over the row's screen bounds | **Native gestures work on API 37 and API 28.** Screen bounds = the row's CSS rect × `devicePixelRatio` + the offset of the largest `android.webkit.WebView` node (the native tree has two). `mobile: swipeGesture` left deletes (Undo restores the count), right copies; `mobile: longClickGesture` (800 ms) opens `context-menu`. W3C touch actions in the WebView context perform both swipes but do not open the long-press menu. The final touch of a gesture does not open the entry |
| SP5 | Write failure (`io`) on a vault file | Read-only `vaults/` folder; picker file replaced by a directory; full data partition; on API 37 and API 28 | **Two methods produce `io` on API 37 and API 28.** App-storage vault: `run-as io.github.wopeh.fevlock chmod 500 vaults`, then a change → `save-banner` with `data-kind="io"`; `chmod 700` and Retry → saved, banner removed. Picker file replaced by a directory of the same name, then a change → `io`. The message differs by API level (API 37: "no permission to write there", API 28: "an input/output error happened"), so tests assert `data-kind`. A full data partition (60 kB free) does not make the save fail |
| SP6 | Seeding app storage | `pm clear`; `adb push` to `/data/local/tmp`, then `run-as io.github.wopeh.fevlock cp`; `config.json` with `version`, `vault.path`, `vault.vaultId`, `vault.displayName` | **Works on API 37 and API 28.** Files are copied with `umask 077` into `vaults/<name>.fevlock` and `config.json`; `vault.path` is `/data/user/0/io.github.wopeh.fevlock/vaults/<name>.fevlock`, `vault.vaultId` comes from header bytes 10–26. The app opens on `screen-unlock` with the display name and unlocks to the seeded entries; seeding takes under 1 s. `adb exec-in` writes nothing on API 28, and piping through `adb shell` alters binary data |
| SP7 | Picker file removed, written over or replaced from adb; page events when the app returns to the foreground | Vault picked from Downloads; `rm` (with and without a media scan), `adb push` over it, `cat` into it, a directory in its place; then a change. Home and back with listeners for `focus`, `blur` and `visibilitychange`; on API 37 and API 28 | **API 37:** the picked address is a media-store id (`…/document/msf%3A137`). Removing the file also removes FevLock's lasting permission (`persisted` 3 → 0); the next save reports `io`, "no permission to write there" (D-09). The address stays dead when a file is put back at the same path. `cat` into the file → `conflict`; `adb push` over it → `io`; a directory → `io`. Started after the file was removed: "Vault file not found" with Save recovery copy as…. **API 28:** the address is the path (`…/document/raw%3A%2Fstorage%2Femulated%2F0%2FDownload%2F…`); the permission stays after a removal; the next save reports `missing`, and Save it here again writes the file again (it opens with `check_vault`). `cat` and `adb push` → `conflict`; a directory → `io`. Started after the file was removed: the unlock screen, and Unlock says "Vault file not found" (D-10). **Both:** Home and back fire only `visibilitychange`, no window `focus` or `blur`, so the outside-change check never runs (D-08). A directory in place of a picker file fails the change check's read, before the recovery copy is written. Tests rewrite a picker file with `cat`, as a sync app writes it in place, and remove it with `rm` |

## 4. Testability tasks in the app

| # | Task | Purpose | Status |
|---|---|---|---|
| T1 | `npm run android:e2e`: debug x86_64 APK with the UI bundled, installed as `io.github.wopeh.fevlock.e2e` ("FevLock E2E"): `FEVLOCK_E2E=1` makes `build.gradle.kts` add `applicationIdSuffix = ".e2e"` and the `src/e2e/res` names to the debug build. Output `src-tauri/gen/android/app/build/outputs/apk/e2e/fevlock-e2e.apk`; AutoQA's default APK and app id | WebView debugging for Appium; data safety (strategy §5) | done |
| T2 | Debug builds read `FEVLOCK_IDLE_SECS` at runtime (desktop) or else at build time (`option_env!`); `npm run android:e2e` builds with 60 s. Measured: unlocked at 50 s, locked at 60.1 s | US-03 AC 2 without a 5-minute wait | done |
| T3 | `check_vault <file> <password> [--entries]` example in `fevlock-core`: one JSON line with the vault id, name, entry, favorite and group counts, sorted titles and a SHA-256 content hash (name, groups, entries; not nonces or `saved_at`), or the open error kind and message; exit 1 on error. 0.2 s for 1,000 entries. `--entries` adds each entry's fields except the password (only whether it is set) | Oracle for persistence and US-17 AC 9 | done |
| T4 | `autoqa/support/fixtures.ts`: bad vaults made at test time from a valid one (wrong magic, truncated header, KDF memory 2 GiB, version 2, unknown KDF id, unknown cipher id); each verified against `check_vault` | US-02 AC 5–7 | done |
| T5 | Test ids `entry-avatar`, `detail-avatar` and `toast-bar`; `data-copied` on the large copy buttons | US-04 AC 2, US-06 AC 2, US-09 AC 3–4 without CSS-class selectors | done |

New `data-testid` values are added to `docs/ui-test-hooks.md` in the same change.
