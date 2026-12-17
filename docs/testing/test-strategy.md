# FevLock — Test strategy

| Document | Content |
|---|---|
| **test-strategy.md** (this file) | Test levels, tools, environments, test data and rules |
| [android-e2e-plan.md](android-e2e-plan.md) | Android E2E work items, order and status |
| [traceability.md](traceability.md) | Coverage of each acceptance criterion |

The test automation code lives in [`autoqa/`](../../autoqa) (**AutoQA**), an npm workspace next
to `ui/`. Terms are explained in the [glossary](../glossary.md).

---

## 0. Summary

FevLock is tested at several levels: Rust unit tests for the vault logic, component tests for
each screen, end-to-end tests of the real app on Android emulators, checks of the release
build, and a few checks by hand on a real phone. Each behaviour is tested at the lowest level
that can catch its failure; the end-to-end tests cover what only exists on a device. Every
acceptance criterion that applies to Android is traced to its test or check.

## 1. Goals

1. Every acceptance criterion that applies to Android is covered by an automated test, a
   lower-level test or a documented manual check, as recorded in
   [traceability.md](traceability.md).
2. The Android E2E suite verifies the integration of the Svelte UI in the WebView, Tauri IPC,
   the Rust core, the Kotlin plugin and the Android platform.
3. Every failure leaves enough evidence to diagnose it without a re-run.
4. A failed run points to a defect in the app, not to an unstable test.

## 2. Test levels

| Level | Location | Covers | Command |
|---|---|---|---|
| Rust unit and property tests | `crates/fevlock-core`, `src-tauri` | Vault format, cryptography, save strategies, conflict detection, search, generator, group rules | `cargo test` |
| Component tests | `ui/src/**/*.test.ts` (Vitest) | UI logic and states with the Rust side faked: validation, dialogs, keyboard handling | `npm test` |
| **Android E2E** | `autoqa/` | The real app on an emulator: flows across UI, Rust, Kotlin and Android | `npm run autoqa` |
| Release gate | `autoqa/` | The release APK, checked from outside the app: permissions, debuggable flag, backup rules, FLAG_SECURE, WebView debugging, cold start | `npm run autoqa:gate`, before a release APK is distributed |
| Manual checks | §12 | The recent-apps view, the keyboard's clipboard preview, a picked vault after a phone restart, moving to a new phone | Per release APK |

Each behaviour is tested at the lowest level that can detect its failure. E2E covers one main
path per acceptance criterion, plus the cases that only exist on a device: the system file
picker, the clipboard, the app lifecycle, system back and the file on disk.

## 3. Scope

**In scope:** the Android app (Android 9 / API 28 and newer), every acceptance criterion of
US-01…US-18 that applies to Android, and the shared Definition of Done (no secrets in logs or
files, every change saved at once).

**Out of scope:**

- Desktop E2E tests. TD-03 names `tauri-driver` for them, and they can reuse AutoQA's
  structure.
- Automated runs on physical devices. The suite needs no changes for one: a device is
  selected by its serial and allowed through `AUTOQA_ALLOWED_SERIALS` (§5). There is no free
  way to reach a physical phone from CI, so physical phones are covered by the manual
  checklist (§12).
- Cloud storage providers (spike S3 covered local storage only), iOS, load testing and
  penetration testing.
- Speed trends in CI ([plan, phase 8](android-e2e-plan.md#phase-8--performance-trends-optional-rejected)).
  GitHub's runners differ from run to run, and the emulator draws frames in software, so the
  figures would show the machine more than the app.

## 4. Tools

| Tool | Role | Rationale |
|---|---|---|
| **Appium**, **UiAutomator2** driver | Device automation | FevLock is a hybrid app: screens are HTML in a WebView, while the file picker, system back, Recents and backgrounding are native. Appium drives both contexts (`NATIVE_APP`, `WEBVIEW_<app id>`) |
| **WebdriverIO** | Test client | Widely used Appium client with built-in waiting, retrying assertions and reporters |
| **TypeScript** | Language | Same language and tooling as `ui/` |
| **Mocha** | Test framework | WebdriverIO's default; `describe` / `it` / hooks, the same structure as the Vitest tests |
| **adb** | Device setup and inspection | Install, file push, `run-as`, `screencap`, `logcat`, `dumpsys` |
| **check_vault** (Rust example) | Test oracle | Reads a vault file independently of the app and reports its id, entry count and content hash |

## 5. Environments

### Devices

| Device | Purpose |
|---|---|
| AVD `fevlock-e2e`: Android 17 (API 37), x86_64, Google APIs, 1080 × 2400 at 480 dpi (360 dp, the minimum width in US-16) | Full suite |
| AVD `fevlock-e2e-api28`: Android 9 (API 28), x86_64 | Full suite on the minimum supported version; in CI, the suites chosen in the run form |
| Physical phone | Manual checklist (§12) |

The target device is selected by `AUTOQA_DEVICE` (an adb serial). Tests contain no
device-specific values.

### CI

GitHub Actions (`.github/workflows/android-e2e.yml`; usage in `autoqa/README.md`) runs AutoQA
on Linux runners with KVM (hardware acceleration for the emulator). The emulator is
`fevlock-e2e`, with the same hardware profile and the same API 37 Google Play image as on the
desktop (`npm run autoqa:avd`). `fevlock-e2e-api28` runs when chosen in the run form. Its
WebView 105 is not part of the Android SDK, so CI downloads Google's APK from a private
repository with a token that can only read it, and `npm run autoqa:webview` checks the APK's
signing certificate before installing it. The release gate also runs when chosen, on a release
build signed with the runner's debug key. While the repository was private, the runner had
2 vCPUs, and WebDriver commands there took 2–6 times as long as on the desktop. Since it became
public, the runner has 4 vCPUs and runs take about half as long; WebDriver commands are still
slower than on the desktop, most of all while the page animates (0.3–0.5 s each while a
toast's bar moves).

### Data safety

Tests wipe app data before each test. Therefore:

1. Tests run only on the dedicated AVDs, never on an emulator with personal data.
2. The e2e APK installs under its own application id (`io.github.wopeh.fevlock.e2e`), so it
   cannot reach the data of an installed release app (plan task T1).
3. AutoQA stops before the first test unless the target is an emulator whose AVD name starts
   with `fevlock-e2e`, or a physical device whose serial is listed in `AUTOQA_ALLOWED_SERIALS`.
4. The release gate installs the release build, whose application id is that of FevLock
   installed for real use (`io.github.wopeh.fevlock`), and wipes its data. It runs on the
   `fevlock-e2e*` AVDs only, never on a physical device.

### Builds

| APK | Build | Use |
|---|---|---|
| e2e APK | `npm run android:e2e`: debug x86_64 build, UI bundled, own application id, test hooks enabled | All UI tests. Debug builds enable WebView debugging, which Appium requires, and leave FLAG_SECURE off, so failure screenshots work |
| Release APK | `npm run android:apk` for phones (ARM); `npm run android:gate` builds the same release build for x86_64 | Release gate only, on the x86_64 build. Release builds disable WebView debugging, so these checks run from outside the WebView: `aapt2` on the APK file, `dumpsys`, `/proc/net/unix` and the accessibility tree on the device |

### Test hooks in the app

The e2e APK locks after 60 s without input instead of 5 minutes (`FEVLOCK_IDLE_SECS`, read at
build time). 60 s is longer than any other wait in a test, so the idle lock does not get in
the way of other tests. The 5 s undo window, the 30 s clipboard clearing and the 30 s background lock keep
their real values, since they are the requirements under test.

## 6. Test data

- **Generated vaults:** `make_test_vault <file> <count> <password> <seed>`
  (`docs/ui-test-hooks.md`), with the minimum key-derivation (KDF) settings, so unlocking is
  fast, and a fixed seed, so the data is the same every time. Standard sizes:
  0 (empty state), about 20 (default), 100 (scrolling, sorting) and 1,000 (search and
  performance). `--kdf=slow` gives a vault whose unlock lasts about a second (US-02 AC 10).
- **Vaults created through the UI** use the production Argon2 settings. Only US-01 and US-16 tests
  create vaults this way.
- **Bad vault files** (`autoqa/support/fixtures.ts`), made at test time from a generated
  vault by changing header bytes: wrong magic, a truncated header, KDF memory above the limit,
  format version 2, an unknown KDF id and an unknown cipher id (US-02 AC 5–7). Each names the
  open error it must produce.
- **Oracle:** `check_vault <file> <password>` (Rust example in `fevlock-core`) reads a vault
  pulled from the device and prints one JSON line: vault id, name, entry, favorite and group
  counts, sorted titles and a content hash, or the open error; with `--entries`, each
  entry's fields except the password (only whether it is set). Tests assert on it instead
  of trusting the app's own display.
- **Canary secrets:** every secret a test uses contains `CANARY-`: the master password
  (`CANARY-master-7f3a`), the entry passwords of generated vaults (`CANARY-1a2b3c4d-7`) and the
  passwords and queries tests type. After every test, logcat since the test started, the app's
  folder (with its WebView storage) and Downloads are pulled to the computer and searched for
  `CANARY-` as UTF-8 and as UTF-16LE. No command sent to the device contains the canary, since
  adbd (the device side of adb) logs every shell command. A finding fails the run. Passwords the app's generator makes
  are random and not covered.
- **Seeding:** tests that do not cover vault creation or opening start with a vault and
  `config.json` placed in app storage through `adb` and `run-as`.

## 7. Test design rules

1. **Independence.** `beforeEach` force-stops the app, wipes its data and seeds the required
   state. Tests pass in any order and in isolation.
2. **Setup through adb, behaviour through the UI.** Preconditions are created directly; the
   behaviour under test is exercised the way a user would.
3. **Two-sided assertions.** Check the visible result and the stored result (the oracle, or a
   relaunch).
4. **Wait for states, not for time.** Tests wait for screen roots, `data-state` attributes
   and toasts. A fixed pause is used only where time is the point: to check that something
   does not happen, or to let one of the app's time rules pass. Requirement timers are
   verified on both sides of the limit (for example, Undo at 4 s and 6 s).
5. **`data-testid` selectors only.** The ids are a contract documented in
   `docs/ui-test-hooks.md`. Missing ids are added to the app and that document together.
   The exception is the release gate: the release build has no WebView debugging, so it sees
   the page natively, through Android's accessibility tree, by role and visible text.
6. **One behaviour per test**, structured Arrange / Act / Assert. Titles start with the
   criterion: `US-08 AC3: Undo restores the entry with all its fields`.
7. **Screen objects.** Each screen is a module in `autoqa/support/screens/` that owns its
   selectors and actions; specs do not use test ids directly.

## 8. Suites

Tags appear in test titles and are selected with `--mochaOpts.grep` (a regular expression
over the full title). Spec files without a matching test are skipped without starting a
session. Every title also starts with its criterion, so `US-07` selects one story.

| Command | Runs |
|---|---|
| `npm run autoqa` | Everything |
| `npm run autoqa:smoke` | `@smoke` |
| `npm run autoqa:quick` | Everything except `@slow` |
| `npm run autoqa -- --mochaOpts.grep "<tag or US-NN>"` | One area or story |

**Area tags** (on the `describe` block of each story's spec):

| Tag | Stories |
|---|---|
| `@access` | US-01–03, US-18: create, unlock, lock, get back to a vault |
| `@browse` | US-04, US-11, US-13: list, search, favorites |
| `@editing` | US-05, US-07, US-08, US-10: add, edit, delete, generator |
| `@details` | US-06, US-09: view, copy |
| `@groups` | US-12 |
| `@android-platform` | US-14–16, and the Android-only criteria of other stories (a nested `describe` in the story's spec, for example the lifecycle and clipboard tests of US-03 and US-09) |
| `@save-problems` | US-17 |
| `@security` | TD-03 security boundary |

**Suites:**

| Suite | Content | Time budget | Local | CI |
|---|---|---|---|---|
| `@smoke` | Main user path as short independent tests, both AVDs | < 10 min | Before commits that touch the app | Every push (API 37); API 28 by hand |
| regression | All automated criteria | < 45 min | Before release APKs and large changes | By hand (run form) |
| `@android-platform` | Lifecycle, clipboard, gestures, system back, pickers, layout | in regression | as regression | as regression |
| `@save-problems` | US-17 fault injection, recovery copies | in regression | as regression | as regression |
| `@slow` | Tests waiting on real timers (30 s background lock and clipboard clear, 60 s idle lock in the e2e APK) | — | in regression | not in push runs; can be skipped in the run form |
| `@timing` | Tests that depend on the emulator's speed: they act or check within an app timer (Undo's 5 s, a 3 s toast, a 1 s checkmark, the 30 s clipboard clear or copy toast while other steps run) or measure frame timing (US-02 AC 10). 10 tests | — | in smoke and regression | left out (a run form option, on by default): on the public 4-vCPU runners they still fail now and then, more often on a slow runner; on the 2-vCPU runner of the private repository most failed |
| release gate | Release APK checks (`*.gate.ts`, `npm run autoqa:gate`) | < 5 min | Before distributing an APK | By hand (a run form option; after the chosen tests) |

## 9. Evidence and reporting

- On failure, AutoQA stores a screenshot (`adb exec-out screencap -p`), the WebView page
  source and the test's logcat lines in `autoqa/.artifacts/<run>/<test>/`.
  `AUTOQA_SCREENSHOTS=all` keeps screenshots of passing tests as well.
- Reporters: spec (console) and JUnit XML (CI). The secret scan adds its own result,
  `junit/secret-scan.xml`, and a `Secret scan:` line at the end of the run.
- AutoQA sets the device's logcat buffer to 8 MiB, so one test's log fits for the scan and
  the evidence.
- `autoqa/.artifacts/` is not committed.
- In CI the run's page lists the totals, each failed test with its message and the secret
  scan; the run's `autoqa/.artifacts/` is attached to the run and kept 14 days.

## 10. Flaky tests

1. No silent retries. Retries are allowed only for `@slow` tests and are visible in the
   report.
2. A test that fails intermittently twice within a week is tagged `@quarantine`, excluded
   from the suites and documented with its observed failure.
3. The root cause is fixed (typically a missing state wait); timeouts are not raised to
   hide it.

## 11. Release criteria

- Smoke and regression pass on `fevlock-e2e` and `fevlock-e2e-api28`.
- The release gate passes on the release APK.
- No `@quarantine` test covers a Must criterion.
- No Android-relevant criterion in [traceability.md](traceability.md) is still `planned`.
- The manual checklist (§12) is completed on a physical phone.

## 12. Manual checklist (physical phone, per release APK)

1. Recents shows a blank card; screenshots are blocked (US-03 AC 6, US-16 AC 9).
2. A copied password appears as dots in the keyboard's clipboard panel (US-09 AC 7, Android 13+).
3. A picker-opened vault is remembered after a phone restart (US-16 AC 11).
4. When changing phones: device-to-device transfer moves the vault (US-16 AC 14).

**Speed on a real phone is not checked:** unlock time (US-02 AC 10), smooth scrolling and
animations with 1,000 entries (US-04 AC 7, US-15 AC 1) and cold start within 2 s
(US-15 AC 5). On a project these would be automated checks on real phones in a device cloud,
run for each release. This project has no device cloud (they are paid), and the emulator's
figures do not stand in for a phone's ([plan, phase 8](android-e2e-plan.md#phase-8--performance-trends-optional-rejected)).

## 13. Risks

| Risk | Mitigation |
|---|---|
| Chromedriver does not match the emulator's WebView | Spike SP1 (an early experiment, [plan §3](android-e2e-plan.md#3-spikes)); Appium downloads the matching Chromedriver |
| System file picker differs across Android versions and vendors | Few picker tests; picker steps isolated in `autoqa/support/picker.ts` |
| Android 9 ships WebView 69, which cannot run the UI; Chromedriver 137+ cannot automate Android 9 | The API 28 AVD runs WebView 105, the supported minimum, installed by `npm run autoqa:webview`; a run on an older WebView stops before the first test |
| Android 17 (API 37) `system_server` deadlocks when `dumpsys activity cao` runs while the cached-app freezer updates, and the watchdog restarts or reboots the emulator. Appium runs that dump each time it collects WebView details | AutoQA sets `appium:ensureWebviewsHavePages` and `appium:enableWebviewDetailsCollection` to `false`; `toWebview()` waits for the page itself |
| Timer-based tests are unstable on slow emulators | Margins on both sides of each limit, `@slow` tag, no silent retries |
| Emulator behaviour differs from physical phones | Manual checklist |
| Tests reach personal data | Data safety rules (§5) |
| CI time: a full regression takes about an hour on each API level (CI minutes were also limited while the repository was private) | Smoke on push (API 37 only, not for docs-only changes), regression by hand; the API levels run side by side, on Linux runners |
| A WebView APK from outside the SDK could be altered or replaced | Before the install, its package, version and signature are checked, and it must be signed with Google's WebView certificate; in CI the token reads one private repository only and reaches one step |
| On CI runners Android 17's adb daemon restarts just as boot completes, and a command sent in that gap fails | `npm run autoqa:emulator` counts the emulator as booted once adb has answered for 10 s in a row |
| On a fresh emulator Android 9 compiles apps again after boot and the Play Store updates Google's apps; both hold the package manager, so wiping app data before a test waits for minutes on a slow runner | `npm run autoqa:emulator` turns the Play Store off, starts that compile right after boot and waits for it |
| Slow CI runners: a test can miss a short timer in the app, and System UI or the launcher can stop responding | Tests that depend on the emulator's speed are tagged `@timing` and left out in CI by default; steps inside a timer act at once and check afterwards, and what can be done before a timer starts (such as finding where the WebView is on the screen) is done before it. Before each test and each native action AutoQA taps Wait on an "isn't responding" dialog, as a person would |
