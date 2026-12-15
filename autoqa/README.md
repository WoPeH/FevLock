# AutoQA

Android end-to-end tests for FevLock: Appium (UiAutomator2) + WebdriverIO + Mocha, in
TypeScript. Strategy and plan: [docs/testing](../docs/testing/).

## Prerequisites

- Node.js 22.23.4+, 24.22.1+ or 26.12.1+ (the WebdriverIO 10 requirement), and the repository's npm dependencies (`npm install` in the root).
- Android SDK with `platform-tools`, `emulator` and, for the release gate, `build-tools`
  (`aapt2`); `ANDROID_HOME` points to it.
- The AVDs `fevlock-e2e` (API 37) and `fevlock-e2e-api28` (API 28, Android System WebView
  105), set up as described in [the plan](../docs/testing/android-e2e-plan.md#phase-0--setup-and-spikes).
- The e2e APK: `npm run android:e2e` (a debug x86_64 build installed as the separate app
  `io.github.wopeh.fevlock.e2e`, "FevLock E2E"; see [docs/android.md](../docs/android.md)).
- For the release gate only: the x86_64 release APK, `npm run android:gate`.
- The Appium driver, installed once into `autoqa/.appium/`:

  ```
  npm run autoqa:setup
  ```

## Running

```
npm run autoqa:emulator -- api37     # boots emulator-5560 headless (api28: emulator-5562; --window shows it)
npm run autoqa                       # runs all tests on emulator-5560
npm run autoqa:emulator -- stop api37
```

After boot the emulator script turns off the Google app and closes the Play Store: on the
API 28 Google Play image the Google app opens a Play Store window over FevLock that takes
every touch.

WebdriverIO starts and stops Appium itself. The first run on a WebView version downloads the
matching Chromedriver into `autoqa/.appium/`.

| Variable | Default | Meaning |
|---|---|---|
| `AUTOQA_DEVICE` | `emulator-5560` | adb serial of the target device |
| `AUTOQA_APK` | `src-tauri/gen/android/app/build/outputs/apk/e2e/fevlock-e2e.apk` | APK under test; installed when the device has no install of this exact file |
| `AUTOQA_APP_ID` | `io.github.wopeh.fevlock.e2e` | Application id of that APK |
| `AUTOQA_SCREENSHOTS` | `failures` | `all` also keeps a screenshot of each passing test |
| `AUTOQA_ALLOWED_SERIALS` | (empty) | Comma-separated serials of physical devices allowed as targets |
| `AUTOQA_APPIUM_PORT` | `4723` | Port of the Appium server |

| `AUTOQA_RELEASE_APK` | `src-tauri/gen/android/app/build/outputs/apk/gate/fevlock-release-x86_64.apk` | Release APK for the release gate |

Example: `AUTOQA_DEVICE=emulator-5562 npm run autoqa` runs the tests on API 28.

### Running a part

```
npm run autoqa:smoke                                  # @smoke
npm run autoqa:quick                                  # everything except @slow
npm run autoqa -- --mochaOpts.grep "@editing"         # one area
npm run autoqa -- --mochaOpts.grep "US-02 AC3"        # one story or criterion
npm run autoqa -- --spec specs/us-05-add-entry.e2e.ts # one file
```

Area tags (`@access`, `@browse`, `@editing`, `@details`, `@groups`, `@android-platform`,
`@save-problems`, `@security`) and suite tags (`@smoke`, `@slow`) are listed in
[the strategy, §8](../docs/testing/test-strategy.md#8-suites).

### Release gate

```
npm run android:gate     # release build for x86_64 (the phone APK, npm run android:apk, is ARM only)
npm run autoqa:gate      # the gate specs (specs/*.gate.ts) on emulator-5560
```

The gate checks the release APK file with `aapt2` (permissions, debuggable flag, backup rules)
and the installed release build from outside the app: `dumpsys window` (FLAG_SECURE),
`/proc/net/unix` (no WebView debugging socket) and the accessibility tree (the welcome
screen). Cold start times go to `cold-start-<serial>.json` in the run's folder and to the
console; they are recorded, not judged. Screenshots of the release build are black
(FLAG_SECURE).

## Data safety

Every test wipes the app's data. AutoQA stops before the first test unless the target is an
emulator whose AVD name starts with `fevlock-e2e`, or a physical device listed in
`AUTOQA_ALLOWED_SERIALS`. The release gate installs the release build, which has the
application id of FevLock installed for real use (`io.github.wopeh.fevlock`), and wipes its
data: it runs on `fevlock-e2e*` emulators only, never on a physical device.

## Evidence

The run ends with WebdriverIO's `Spec Files:` line, which counts spec files (a file passes
when all its tests pass), AutoQA's `Tests:` line with the test totals from the JUnit files,
and the `Secret scan:` line.

### Secret scan

After every test, AutoQA pulls logcat (since the test started), the app's folder with its
WebView storage, and `/sdcard/Download` to the computer and searches them for `CANARY-`, as
UTF-8 and UTF-16LE (`support/secrets.ts`). Every secret a test uses contains it (`TEST_PASSWORD`,
the generated vaults' entry passwords). A finding is listed under `Secret scan:` with the test,
the place and the text around it; it fails the run (exit code 1) and `junit/secret-scan.xml`.
The scans take about 0.2 s a test. The release gate has no secret scan.

Each run writes to `autoqa/.artifacts/<date>_<time>/`: `wdio-appium.log`, JUnit XML in
`junit/`, and for each failed test a folder with `screenshot.png`, `webview.html` (the DOM),
`native.xml` (the native view tree) and `logcat.txt` (the device log since the test started).
`autoqa/.artifacts/` is not committed.

## Layout

| Path | Content |
|---|---|
| `wdio.conf.ts` | WebdriverIO configuration: capabilities, Appium service, reporters, hooks |
| `wdio.gate.conf.ts` | The release gate's configuration: `specs/*.gate.ts` on the release APK |
| `specs/` | Tests, one file per user story: `us-NN-<name>.e2e.ts`; test titles start with `US-NN ACn:`, so a search for `US-01 AC1` finds the test. `release-gate.gate.ts`: the release gate |
| `support/config.ts` | Settings from the environment |
| `support/adb.ts` | adb commands: shell, install, push into app storage, screenshots, logcat |
| `support/device.ts` | Data-safety check and APK install, run once before the tests |
| `support/app.ts` | App lifecycle: `startFresh()` wipes app data and starts the app |
| `support/contexts.ts` | Switching between the WebView and the native context |
| `support/selectors.ts` | `byTestId()`: elements by `data-testid` ([docs/ui-test-hooks.md](../docs/ui-test-hooks.md)) |
| `support/evidence.ts` | Failure evidence |
| `support/fixtures.ts` | Bad vault files for US-02 AC 5–7, made from a valid vault |
| `support/vault.ts` | Test vaults (`make_test_vault`), the `check_vault` oracle, files read back from the device |
| `support/picker.ts` | The system file picker: open from Downloads, save as |
| `support/gestures.ts` | Swipe and long-press as native gestures |
| `support/gate.ts` | Release gate: the APK read with `aapt2`, the installed release build seen through `dumpsys`, `/proc` and the accessibility tree |
| `support/secrets.ts` | The secret scan after every test |
| `support/boundary.ts` | TD-03: the page's text and field values, and the Rust side's replies to the page, recorded |
| `support/faults.ts` | Save problems caused from outside the app (US-17): read-only `vaults/` folder, recovery copies |
| `support/screens/` | Screen objects: each screen's elements and actions (`unlock.unlockWith(password)`) |
| `scripts/` | `emulator.ts` (start/stop AVDs), `setup.ts` (Appium driver install) |

## Writing a test

- Start each test with `await startFresh()` in `beforeEach`, then `await toWebview()`. To start
  from a remembered vault: `startFresh({ launch: false })`, `seedVault(testVault(20))`,
  `launchApp()`. Generated vaults use `TEST_PASSWORD`.
- Use the screen objects (`support/screens`) rather than test ids in specs.
- Put the story's area tag on its `describe`, and `@smoke` / `@slow` on the tests that belong
  there. Starting from a remembered, unlocked vault: `await startWithVault()`.
- System back is `systemBack()` (native), not `browser.back()` (WebView history). After typing,
  call `closeKeyboard()` first: while the soft keyboard is open, the first back press only
  closes it.
- Time a short UI state (a checkmark, a highlight) inside the page with a `MutationObserver`,
  not with WebDriver polling: each command takes tens of milliseconds.
- For a tap that must land at a given moment (Undo at 4 s), measure the time with the page's
  clock (`toast.watch()`, `toast.age()`) and tap natively (`tapPoint()` before the wait,
  `tapAt()` after it): a WebDriver click can take over a second to land.
- Check saved data with `checkVault(pullAppFile('vaults/E2E.fevlock'))`, not only with the UI.
- Make every secret a test types contain `CANARY-` (`CANARY-entry-5c1d`), so the secret scan
  looks for it. Never send it to the device in an adb shell command: adbd logs the command,
  and the scan reports it.
- Find elements with `byTestId()`; switch to the native context (`inNative()`) only for system
  UI such as the file picker.
- Assert with `expect(...)` from WebdriverIO: it retries until the condition holds or
  `waitforTimeout` (10 s) passes, so tests need no sleeps.
