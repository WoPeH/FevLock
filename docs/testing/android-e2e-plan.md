# Android E2E plan (AutoQA)

Work items, order and status of the Android E2E suite. Approach: [test-strategy.md](test-strategy.md).
Coverage: [traceability.md](traceability.md).

**Status (2026-12-12):** decisions made; phase 0 not started.

Each phase is reviewed before it is committed.

---

## 1. Decisions (2026-12-12)

| # | Topic | Decision |
|---|---|---|
| D1 | Tools | Appium (UiAutomator2) + WebdriverIO + TypeScript + Mocha |
| D2 | Execution | Local Windows machine with an emulator; CI added in phase 7 |
| D3 | APKs | Debug e2e APK with the UI bundled and test hooks, for UI tests; release APK for the release gate only |
| D4 | Devices | AVD `fevlock-e2e` (API 37, 360 dp) for the full suite, AVD `fevlock-e2e-api28` for smoke, manual checks on a physical phone. Physical devices can be automated later by serial |
| D5 | Test data | `make_test_vault` with fixed seeds, committed fixtures, canary secrets |
| D6 | Location | Code in `autoqa/`, documents in `docs/testing/`; both committed |
| D7 | Reporting | Spec + JUnit XML; screenshot, page source and logcat on failure in `autoqa/.artifacts/` |
| D8 | App changes | Testability changes in the app are approved (tasks T1–T4) |

## 2. Phases

| Phase | Deliverable | Status |
|---|---|---|
| 0 | AVDs, Appium installed, spikes SP1–SP6 answered | not started |
| 1 | AutoQA skeleton: one passing test, failure evidence | — |
| 2 | Testability tasks T1–T4, seeding helpers, screen objects, `@smoke` | — |
| 3 | Regression for US-01…US-13 | — |
| 4 | `@android-platform` | — |
| 5 | `@save-problems` (US-17) | — |
| 6 | Release gate, secret scans, traceability complete | — |
| 7 | CI on GitHub Actions | — |
| 8 (optional) | Performance trends | — |

### Phase 0 — Setup and spikes

- [ ] Install the Appium server and the UiAutomator2 driver; verify with `appium driver doctor uiautomator2`.
- [ ] Create AVD `fevlock-e2e`: API 37, x86_64, custom hardware profile 1080 × 2400 at 480 dpi.
- [ ] Create AVD `fevlock-e2e-api28`: API 28, x86_64.
- [ ] Answer spikes SP1–SP6 (§3) and record the results.

**Exit:** every spike has a recorded result; the plan reflects any consequences.

### Phase 1 — AutoQA skeleton

- [ ] `autoqa/` npm workspace: `package.json`, `tsconfig.json`, `wdio.conf.ts`; root script `npm run autoqa`.
- [ ] Configuration from the environment: `AUTOQA_DEVICE`, `AUTOQA_APK`, device allow-list.
- [ ] `support/adb.ts`: shell, install, push, `run-as`, `screencap`, logcat (clear, read since a mark).
- [ ] `support/contexts.ts`: switch to and wait for the WebView or native context.
- [ ] `afterEach` failure evidence in `autoqa/.artifacts/`.
- [ ] First test: `US-01 AC1: first start shows the welcome screen`.
- [ ] `autoqa/README.md`: prerequisites, starting the emulator and Appium, running tests.

**Exit:** one command runs the test green; a deliberately failing assertion produces a
screenshot, page source and logcat in `.artifacts/`.

### Phase 2 — Testability, seeding, smoke

App tasks T1–T4 (§4).

- [ ] `support/vault.ts`: create (`make_test_vault`), verify (`check_vault`), sha256 of a device file.
- [ ] `support/app.ts`: reset (force-stop + wipe), seed vault and `config.json`, launch, push to Downloads.
- [ ] Screen objects: Welcome, Create, Unlock, Main (phone layout), EntryRow, Details, EntryForm, Toast.
- [ ] `@smoke`: create a vault and dismiss the banner → relaunch, wrong then correct password → add an entry through the FAB (verified by the oracle) → details, reveal, large copy button → swipe left and Undo → system back keeps the scroll position → Lock.
- [ ] Smoke passes on both AVDs.

### Phase 3 — Regression US-01…US-13

- [ ] One spec per story (`us01-create.e2e.ts` … `us13-favorites.e2e.ts`) covering the `planned` + `reg` rows of [traceability.md](traceability.md).
- [ ] Traceability updated (`planned` → `automated`, with the spec) as tests are added.

### Phase 4 — Android platform

- [ ] Lifecycle: 20 s in the background does not lock, 35 s locks (US-03 AC 3); system back on the list does not lock (US-16 AC 15); idle lock with the short e2e duration (US-03 AC 2); unsaved form input discarded on lock (US-03 AC 4).
- [ ] Clipboard: cleared at 30 s in the foreground; later user content kept; cleared in the background; cleared on lock (US-09 AC 5–6, US-03 AC 5).
- [ ] Gestures: swipe right copies, swipe left deletes, long-press menus on rows and groups (US-16 AC 5–6, US-12 AC 4).
- [ ] Pickers: open an existing vault, remembered after an app restart, saves written to it; Save a copy (US-16 AC 11–12, US-02 AC 9).
- [ ] Layout: 48 dp targets and safe-area insets from element bounds; display-cutout overlay (US-16 AC 7, US-13 AC 6).
- [ ] Remove animations honoured after a restart (US-16 AC 16, US-15 AC 4).
- [ ] Website URL opens a browser (US-06 AC 5).

### Phase 5 — Save problems (US-17)

- [ ] Missing file: picker file deleted through adb, then an entry changed → `missing` banner → Save it here again / Save a copy as… (AC 5).
- [ ] Conflict: older copy pushed over the picker file, then an entry changed → dialog with all three options; Cancel leaves the file byte-identical (AC 6).
- [ ] External change without unsaved changes: file changed, app backgrounded and resumed → Reload (AC 7).
- [ ] Not saved + Lock → "Your changes aren't saved" dialog (AC 3).
- [ ] Not saved + background lock → recovery copy → restore offered on the next unlock, all three US-02 AC 11 cases (AC 4).
- [ ] Write error (`io`) with Retry and a follow-up change (AC 1–2), using the SP5 method.
- [ ] After each test in this suite, the oracle confirms a complete vault file (AC 9).

### Phase 6 — Release gate, secrets, traceability

- [ ] Release gate: no INTERNET permission, `allowBackup="false"`, data-extraction rules (APK manifest); FLAG_SECURE on the window (`dumpsys window`); cold-start time recorded (`am start -W`).
- [ ] Secret scan after every run: canaries in logcat, `config.json` and other app files (DoD).
- [ ] The entry password is absent from the page source before Reveal (TD-03).
- [ ] The search query is not stored (US-11 AC 8).
- [ ] No `planned` rows remain in [traceability.md](traceability.md).

### Phase 7 — CI

- [ ] GitHub Actions workflow on a Linux runner with KVM and an emulator action.
- [ ] e2e APK built in CI; Gradle and Cargo caches.
- [ ] Smoke on every push; regression nightly and on demand; artifacts uploaded on failure; JUnit results published.
- [ ] Actions minutes monitored (private repository).

### Phase 8 — Performance trends (optional)

- [ ] Search latency with 1,000 entries from WebView performance marks (US-11 AC 7).
- [ ] Frame timing while scrolling via `dumpsys gfxinfo` (US-04 AC 7, US-15 AC 1).
- [ ] Cold-start trend (US-15 AC 5). Emulator figures are tracked as trends, not pass/fail.

## 3. Spikes

| # | Question | Approach | Result |
|---|---|---|---|
| SP1 | Can Appium enter the Tauri WebView and locate `data-testid` elements on API 37 and API 28? | Session with the debug APK; list and switch contexts; find `screen-welcome`; Chromedriver autodownload | — |
| SP2 | Can tests drive the system "open" and "create file" pickers? | Native context: navigate to Downloads, pick a file, save a new file; both API levels | — |
| SP3 | How is clipboard content read in a test? | Appium `getClipboard` on API 37; fallback: paste into FevLock's search field and read its value | — |
| SP4 | How are swipe and long-press performed on a row? | W3C pointer actions in the WebView context vs. a native swipe over the row's screen bounds | — |
| SP5 | How is a save to a picker file made to fail (`io`)? | Candidates: revoke the URI permission, fill the emulator's storage, a read-only provider | — |
| SP6 | Can app storage be seeded? | `adb push` to `/data/local/tmp`, `run-as io.github.wopeh.fevlock cp …`; write `config.json` (`version`, `vault.path`, `vault.vault_id`, `vault.display_name`) | — |

## 4. Testability tasks in the app

| # | Task | Purpose |
|---|---|---|
| T1 | `npm run android:e2e`: debug x86_64 APK with the UI bundled; check whether it can use its own application id (`io.github.wopeh.fevlock.e2e`), for example via an environment variable read in `build.gradle.kts` | WebView debugging for Appium; data safety (strategy §5) |
| T2 | Build-time idle-lock duration for the e2e APK (`FEVLOCK_IDLE_SECS` is currently read at runtime, which an Android app cannot receive) | US-03 AC 2 without a 5-minute wait |
| T3 | `check_vault` example in `fevlock-core`: `check_vault <file> <password>` prints the vault id, entry count and a content hash, or the open error | Oracle for persistence and US-17 AC 9 |
| T4 | Fixtures: broken header, newer version, unknown KDF, KDF settings out of limits | US-02 AC 5–7 |

New `data-testid` values are added to `docs/ui-test-hooks.md` in the same change.

## 5. Open items

- Allure reporting: decide once the regression suite is in place.
