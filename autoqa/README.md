# AutoQA

Android end-to-end tests for FevLock: Appium (UiAutomator2) + WebdriverIO + Mocha, in
TypeScript. Strategy and plan: [docs/testing](../docs/testing/).

## Prerequisites

- Node.js 22.23.4+, 24.22.1+ or 26.12.1+ (the WebdriverIO 10 requirement), and the repository's npm dependencies (`npm install` in the root).
- Android SDK with `platform-tools`, `emulator` and `build-tools` (`aapt2` for the release
  gate, `apksigner` for the WebView install); `ANDROID_HOME` points to it.
- The AVDs `fevlock-e2e` (API 37) and `fevlock-e2e-api28` (API 28, Android System WebView
  105), set up as described in [the plan](../docs/testing/android-e2e-plan.md#phase-0--setup-and-spikes).
  `npm run autoqa:avd -- api37` (or `api28`) creates one with the expected hardware once its
  system image is installed (`EMULATORS` in `support/config.ts`). WebView 105 on API 28:
  `npm run autoqa:webview -- api28 <APK>` with the emulator running. The APK is Google's and
  stays outside the repository; the script checks its package, version and signing
  certificate before installing it. A run on an older WebView stops before the first test.
- The e2e APK: `npm run android:e2e` (a debug x86_64 build installed as the separate app
  `io.github.wopeh.fevlock.e2e`, "FevLock E2E"; see [docs/android.md](../docs/android.md)).
- For the release gate only: the x86_64 release APK, `npm run android:gate`.
- The Appium driver, installed once into `autoqa/.appium/`:

  ```
  npm run autoqa:setup
  ```

## Running

```
npm run autoqa:emulator -- api37     # boots emulator-5560 headless (api28: emulator-5562; --window shows it);
                                     # on API 28 it then waits for Android's post-boot app compile (about 20 s)
npm run autoqa                       # runs all tests on emulator-5560
npm run autoqa:emulator -- stop api37
```

After boot the emulator script turns off the Google app and the Play Store (`pm enable
<package>` turns one on again). On the API 28 Google Play image the Google app opens a Play
Store window over FevLock that takes every touch, and the Play Store updates Google's apps in
the background, which holds up the `pm clear` before each test. On Windows the emulator runs
without a terminal window.

Before each test and before each native action (`inNative()`: system back, native touches,
keys), AutoQA taps Wait when Android shows an "isn't responding" dialog, as a person would; so
does the release gate while it waits for the welcome screen. On a slow emulator System UI, the
launcher or a cold-starting FevLock can take more than Android's 5 s to answer, and the dialog
would take the touch or key; after Wait it can come back while the app stays stuck. The output
then shows `Android shows "<app> isn't responding" (<Android's reason>); tapping Wait.` The
check costs about 0.1 s per native action.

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
| `AUTOQA_GREP` | (empty) | Mocha grep for the run, as `--mochaOpts.grep`; CI sets it from the run form |
| `AUTOQA_RUN_ID` | date and time | Name of the run's folder in `autoqa/.artifacts/` |
| `AUTOQA_PREBUILT_TOOLS` | (empty) | `1`: `make_test_vault` and `check_vault` are already built (CI), so AutoQA does not run Cargo |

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
`@save-problems`, `@security`) and suite tags (`@smoke`, `@slow`, `@timing`) are listed in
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

## CI

`.github/workflows/android-e2e.yml` runs AutoQA on GitHub Actions, on Linux runners with an
API 37 emulator and, when asked, an API 28 one:

- **On push** (any branch, unless only `docs/` or Markdown files changed): `@smoke` without
  `@timing`. A newer push to the same branch cancels a push run still going.
- **By hand:** Actions → Android E2E → Run workflow. The form picks the API levels, the suite
  (Smoke only, Full regression, or the areas ticked below it), whether to skip `@slow` and
  `@timing` (on by default), a title filter such as `US-05 AC3`, and whether the release gate
  runs too. `scripts/ci-plan.ts` turns it into `AUTOQA_GREP`. API 28 needs a secret (below).

`@timing` tests depend on the emulator's speed: they act or check within an app timer, such
as tapping Undo within its 5 s or reading a 3 s toast, or measure frame timing. A private
repository's runner has 2 vCPUs, and there WebDriver commands take 2–6 times as long as on
a desktop PC, so these tests fail there; they run locally.

Jobs: **Plan** reads the form. **Build** makes the e2e APK and the vault tools once (Cargo,
Gradle and npm caches), and with the release gate the x86_64 release APK, signed with the
runner's debug key (the gate checks the build's settings, not its signer). **Test** runs once
per API level: it installs the emulator and the system image with `sdkmanager`, creates the
AVD with `npm run autoqa:avd`, boots it with `npm run autoqa:emulator` (on API 28 then
installs WebView 105 with `npm run autoqa:webview`) and runs `npm run autoqa` with
`AUTOQA_PREBUILT_TOOLS=1`, then `npm run autoqa:gate` when the release gate was ticked.

Results: the run's page shows the totals, each failed test with its message, and the secret
scan (`scripts/ci-summary.ts`), and the release gate's totals in a section of their own. The
run's `autoqa/.artifacts/` folder, with JUnit XML, failure evidence and the Appium and emulator
logs, is attached to the run as `evidence-api37` (`evidence-api28`) for 14 days.

A push run takes 16–20 minutes: Build about 6 (with warm caches), installing the emulator
and image about 1.5, boot about 1.5, the smoke tests 7–8. GitHub counts each job in whole
minutes, so a push uses about 18 of the account's runner minutes. A full regression takes
about 1 hour 55 minutes (the tests alone about 1:45, three times as long as on a desktop PC),
about 115 runner minutes. Each API level ticked adds a Test job of its own. On API 28 smoke
takes 9–12 minutes: boot 1–2, Android's post-boot app compile 1–1.5, installing WebView 105
half a minute, the tests 4–6. The release gate adds about 8 minutes to Build (the release
APK) and 1 to each Test job.

The workflow can read the repository and nothing else (`permissions: contents: read`). It
pins every action to a commit and has no `pull_request` trigger, so code from a fork never
runs in it. Its one secret, `WEBVIEW_APK_TOKEN`, goes to the step that downloads WebView 105
and to no other.

### API 28 in CI

API 28 needs Android System WebView 105, which is not part of the Android SDK, and Google's
APK cannot be published with this repository. It is kept in a private repository and read
with a token that can do nothing else. Set up once:

1. A private repository `fevlock-ci-assets` in the same account, with a release tagged
   `webview-105.0.5195.136` that has the asset `webview-105.0.5195.136-x86_64.apk`.
2. A fine-grained personal access token (GitHub → Settings → Developer settings): repository
   access to `fevlock-ci-assets` only, the permission Contents: Read-only, and an expiry date.
3. In this repository: Settings → Secrets and variables → Actions → New repository secret,
   named `WEBVIEW_APK_TOKEN`, holding the token.

Without the secret, a run with API 28 ticked stops in Plan, before the build. When the token
has expired, the Download WebView 105 step fails and says so: make a new token and replace
the secret's value. `npm run autoqa:webview` checks the downloaded APK as it does locally.

## Layout

| Path | Content |
|---|---|
| `wdio.conf.ts` | WebdriverIO configuration: capabilities, Appium service, reporters, hooks |
| `wdio.gate.conf.ts` | The release gate's configuration: `specs/*.gate.ts` on the release APK |
| `specs/` | Tests, one file per user story: `us-NN-<name>.e2e.ts`; test titles start with `US-NN ACn:`, so a search for `US-01 AC1` finds the test. `release-gate.gate.ts`: the release gate |
| `support/config.ts` | Settings from the environment |
| `support/adb.ts` | adb commands: shell, install, push into app storage, screenshots, logcat |
| `support/device.ts` | Data-safety check, WebView version check and APK install, run once before the tests |
| `support/sdk.ts` | The SDK's `aapt2` and `apksigner` |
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
| `scripts/` | `emulator.ts` (start/stop AVDs), `avd.ts` (create an AVD), `webview.ts` (install WebView 105 on API 28), `setup.ts` (Appium driver install), `ci-plan.ts` and `ci-summary.ts` (CI: the run form read into a grep, the results written to the run page) |

## Writing a test

- Start each test with `await startFresh()` in `beforeEach`, then `await toWebview()`. To start
  from a remembered vault: `startFresh({ launch: false })`, `seedVault(testVault(20))`,
  `launchApp()`. Generated vaults use `TEST_PASSWORD`.
- Use the screen objects (`support/screens`) rather than test ids in specs.
- Put the story's area tag on its `describe`, and `@smoke` / `@slow` / `@timing` on the tests
  that belong there. Starting from a remembered, unlocked vault: `await startWithVault()`.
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
