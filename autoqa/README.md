# AutoQA

AutoQA is FevLock's Android end-to-end test suite. It installs the app on an Android
emulator and uses it as a person would: it taps, types, swipes, presses Back and Home, and
picks files in Android's file picker. Then it checks both what the screen shows and what was
saved in the vault file.

It is written in TypeScript with WebdriverIO and Mocha, and drives the emulator through
Appium and its UiAutomator2 driver.

- What is tested, at which level and why: [test strategy](../docs/testing/test-strategy.md).
- The work in phases, with what each phase found: [plan](../docs/testing/android-e2e-plan.md).
- Terms: [glossary](../docs/glossary.md).

## Prerequisites

- Node.js 22.23.4+, 24.22.1+ or 26.12.1+ (required by WebdriverIO 10), and the repository's
  npm dependencies (`npm install` in the root).
- The Android SDK with `platform-tools`, `emulator` and `build-tools`, and `ANDROID_HOME`
  pointing to it. From `build-tools`, the release gate uses `aapt2` and the WebView install
  uses `apksigner`.
- Two emulators (AVDs): `fevlock-e2e` (API 37) and `fevlock-e2e-api28` (API 28). Once the
  system image is installed, `npm run autoqa:avd -- api37` (or `api28`) creates the AVD with
  the expected hardware (`EMULATORS` in `support/config.ts`). The manual steps are in
  [the plan](../docs/testing/android-e2e-plan.md#phase-0--setup-and-spikes).
- On the API 28 emulator, Android System WebView 105: start the emulator, then run
  `npm run autoqa:webview -- api28 <APK>`. The APK is Google's, so it is not in the
  repository; the script checks its package, version and signing certificate before it
  installs it. A run on an older WebView stops before the first test.
- The e2e APK: `npm run android:e2e`. It is a debug x86_64 build that installs as a separate
  app, `io.github.wopeh.fevlock.e2e` ("FevLock E2E"); see [docs/android.md](../docs/android.md).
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

After boot, the emulator script turns off the Google app and the Play Store
(`pm enable <package>` turns one back on). On the API 28 image the Google app opens a Play
Store window over FevLock that swallows every touch, and the Play Store updates Google's apps
in the background, which blocks the data wipe (`pm clear`) before each test. On Windows the
emulator runs without a terminal window.

On a slow emulator, System UI, the launcher, or FevLock during a cold start can take longer
than Android's 5-second limit to respond. Android then shows an "isn't responding" dialog,
which would catch the next touch or key press. So before each test and before each native
action (`inNative()`: system back, native touches, keys), AutoQA taps **Wait** on such a
dialog, as a person would. The release gate does the same while it waits for the welcome
screen. The dialog can come back after Wait if the app is still stuck. When this happens,
the output shows `Android shows "<app> isn't responding" (<Android's reason>); tapping Wait.`
The check adds about 0.1 s to each native action.

WebdriverIO starts and stops Appium by itself. The first run on a new WebView version
downloads the matching Chromedriver into `autoqa/.appium/`.

| Variable | Default | Meaning |
|---|---|---|
| `AUTOQA_DEVICE` | `emulator-5560` | adb serial of the target device |
| `AUTOQA_APK` | `src-tauri/gen/android/app/build/outputs/apk/e2e/fevlock-e2e.apk` | APK under test; installed unless the device already has this exact file installed |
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

A run in which no test ran fails ("No test matched this selection"), so a filter with a typo
cannot pass with nothing tested. Tests skipped on this Android version still count as run.

### Release gate

```
npm run android:gate     # release build for x86_64 (the phone APK, npm run android:apk, is ARM only)
npm run autoqa:gate      # the gate specs (specs/*.gate.ts) on emulator-5560
```

The gate checks two things:

- **The release APK file**, read with `aapt2`: its permissions, that it cannot be debugged,
  and its backup rules.
- **The installed release build**, seen from outside the app: the screenshot block
  (FLAG_SECURE, through `dumpsys window`), no WebView debugging socket (`/proc/net/unix`),
  and the welcome screen (through Android's accessibility tree).

Cold start times are written to `cold-start-<serial>.json` in the run's folder and to the
console; they are recorded, not judged. Screenshots of the release build come out black,
because of FLAG_SECURE.

## Data safety

Every test wipes the app's data, so AutoQA refuses to start unless the target is an emulator
whose AVD name starts with `fevlock-e2e`, or a physical device listed in
`AUTOQA_ALLOWED_SERIALS`.

The release gate is stricter. It installs the release build, which has the same application
id as FevLock installed for real use (`io.github.wopeh.fevlock`), and wipes its data. So it
runs only on `fevlock-e2e*` emulators, never on a physical device.

## Evidence

A run ends with three summary lines: WebdriverIO's `Spec Files:` line, which counts spec
files (a file passes when all its tests pass); AutoQA's `Tests:` line, with the test totals
from the JUnit files; and the `Secret scan:` line.

Each run writes to `autoqa/.artifacts/<date>_<time>/`: `wdio-appium.log`, JUnit XML in
`junit/`, and a folder for each failed test with `screenshot.png`, `webview.html` (the
page's HTML), `native.xml` (Android's view tree) and `logcat.txt` (the device log since the
test started). `autoqa/.artifacts/` is not committed.

### Secret scan

After every test, AutoQA copies three things to the computer: the device log since the test
started (logcat), the app's folder including its WebView storage, and `/sdcard/Download`. It
searches them for `CANARY-`, in both UTF-8 and UTF-16LE (`support/secrets.ts`). Every secret
a test uses contains this marker: `TEST_PASSWORD` and the entry passwords of generated
vaults.

A finding is listed under `Secret scan:` with the test, the place and the text around it. It
fails both the run (exit code 1) and `junit/secret-scan.xml`. The scan takes about 0.2 s per
test. The release gate has no secret scan.

## CI

`.github/workflows/android-e2e.yml` runs AutoQA on GitHub Actions, on Linux runners with an
API 37 emulator and, when chosen, an API 28 one.

- **On push** to any branch (unless only `docs/` or Markdown files changed): the `@smoke`
  tests, without `@timing`. A newer push to the same branch cancels the push run still going.
- **By hand:** Actions → Android E2E → Run workflow. The form sets the API levels; the suite
  (Smoke only, Full regression, or the areas ticked below it); whether to skip `@slow` tests;
  whether to skip `@timing` tests (ticked by default); an optional title filter such as
  `US-05 AC3` (a filter that matches no test fails the run); and whether the release gate
  runs too. `scripts/ci-plan.ts` turns the form into `AUTOQA_GREP`. API 28 needs a secret
  (see [API 28 in CI](#api-28-in-ci)).

`@timing` tests depend on the emulator's speed: they act or check within an app timer, such
as tapping Undo within its 5 s or reading a 3 s toast, or they measure frame timing. On the
public repository's 4-vCPU runners they mostly pass: a full regression on API 28 passed all
ten. But in runs of these ten alone, up to three failed in a run, more often on a slower
runner. While the repository was private, its runner had 2 vCPUs, WebDriver commands there
took 2–6 times as long as on a desktop PC, and most of them failed. They run locally.

The workflow has three jobs:

- **Plan** reads the form.
- **Build** makes the e2e APK and the vault tools once, using Cargo, Gradle and npm caches.
  With the release gate ticked, it also builds the x86_64 release APK, signed with the
  runner's debug key (the gate checks the build's settings, not who signed it).
- **Test** runs once per API level. It installs the emulator and the system image with
  `sdkmanager`, creates the AVD (`npm run autoqa:avd`) and boots it
  (`npm run autoqa:emulator`; on API 28 it then installs WebView 105 with
  `npm run autoqa:webview`). Then it runs `npm run autoqa` with `AUTOQA_PREBUILT_TOOLS=1`,
  followed by `npm run autoqa:gate` when the release gate was ticked.

**Results.** The run's page shows the totals, each failed test with its message, and the
secret scan result (`scripts/ci-summary.ts`); the release gate gets a section of its own.
The run's `autoqa/.artifacts/` folder (JUnit XML, failure evidence, the Appium and emulator
logs) is attached to the run as `evidence-api37` or `evidence-api28` and kept for 14 days.

**How long it takes.** Measured on the public repository's runners (4 vCPUs), on which
standard runners cost nothing. Each API level ticked adds a Test job of its own, and the Test
jobs run side by side. While the repository was private, its 2-vCPU runners took about twice
as long: 16–20 min for a push run, about 1 h 55 min for a full regression on API 37.

| Run | Time | Where the time goes |
|---|---|---|
| Push: smoke on API 37 | 7–9 min | Build about 2.5 (with warm caches), installing the emulator and image about 1.5, boot about 1, the tests about 3.5 |
| Full regression on both API levels, with the release gate | about 1 h | Build about 6.5; the tests 44–51 min on each API level, side by side. One run with `@timing` included took 1 h 9 min |
| API 28's setup before its tests | about 2.5 min | Installing the emulator and image about 1, boot with Android's post-boot app compile about 1.5, installing WebView 105 under 0.5 |
| Release gate | adds about 4 min to Build and under 30 s to each Test job | Building the release APK; the gate's checks |

**Safety.** The workflow can read the repository and nothing else
(`permissions: contents: read`). It pins every action to a commit and has no `pull_request`
trigger, so code from a fork never runs in it. Its one secret, `WEBVIEW_APK_TOKEN`, goes to
the step that downloads WebView 105 and to no other.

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
| `specs/` | The tests, one file per user story: `us-NN-<name>.e2e.ts`. Test titles start with `US-NN ACn:`, so a search for `US-01 AC1` finds the test. `release-gate.gate.ts` is the release gate |
| `support/config.ts` | Settings from the environment |
| `support/adb.ts` | adb commands: shell, install, push into app storage, screenshots, logcat |
| `support/device.ts` | Run once before the tests: the data-safety check, the WebView version check and the APK install |
| `support/sdk.ts` | The SDK's `aapt2` and `apksigner` |
| `support/app.ts` | App lifecycle: `startFresh()` wipes the app's data and starts the app |
| `support/contexts.ts` | Switching between the WebView and the native context |
| `support/selectors.ts` | `byTestId()`: elements by `data-testid` ([docs/ui-test-hooks.md](../docs/ui-test-hooks.md)) |
| `support/commands.ts` | Changes to two WebdriverIO commands for every spec: visibility checks that work on WebView 105, and clicks that wait until their element is still and not covered |
| `support/evidence.ts` | Failure evidence |
| `support/summary.ts` | The `Tests:` line: totals from the run's JUnit files |
| `support/fixtures.ts` | Broken vault files for US-02 AC 5–7, made from a valid one |
| `support/vault.ts` | Test vaults (`make_test_vault`), the `check_vault` oracle, files read back from the device |
| `support/picker.ts` | The system file picker: open from Downloads, save as |
| `support/gestures.ts` | Swipe, long-press and taps as native gestures |
| `support/clipboard.ts` | The device clipboard, read and written through Appium |
| `support/times.ts` | Times as the app shows them ("3h ago", "8 Dec"), computed on the device |
| `support/layout.ts` | Layout checks in the page: touch target sizes, elements wider than the screen |
| `support/display.ts` | The device's display: settings the layout tests change, system bars, cutout, colours on screen |
| `support/gate.ts` | Release gate: the APK read with `aapt2`, the installed release build seen through `dumpsys`, `/proc` and the accessibility tree |
| `support/secrets.ts` | The secret scan after every test |
| `support/boundary.ts` | The TD-03 security boundary: records the page's text and field values, and every reply the Rust side sends to the page |
| `support/faults.ts` | Save problems caused from outside the app (US-17): a read-only `vaults/` folder, recovery copies |
| `support/screens/` | Screen objects: each screen's elements and actions (`unlock.unlockWith(password)`) |
| `scripts/` | `emulator.ts` (start and stop AVDs), `avd.ts` (create an AVD), `webview.ts` (install WebView 105 on API 28), `setup.ts` (install the Appium driver), `ci-plan.ts` and `ci-summary.ts` (CI: read the run form into a grep, write the results to the run's page) |

## Writing a test

- Start each test with `await startFresh()` in `beforeEach`, then `await toWebview()`. To start
  from a remembered vault: `startFresh({ launch: false })`, `seedVault(testVault(20))`,
  `launchApp()`. To start from a remembered, unlocked vault: `await startWithVault()`.
  Generated vaults use `TEST_PASSWORD`.
- Use the screen objects (`support/screens`) rather than test ids in specs.
- Put the story's area tag on its `describe`, and `@smoke`, `@slow` or `@timing` on the tests
  that belong there.
- System back is `systemBack()` (native), not `browser.back()` (WebView history). After typing,
  call `closeKeyboard()` first: while the soft keyboard is open, the first back press only
  closes it.
- Time a short UI state (a checkmark, a highlight) inside the page with a `MutationObserver`,
  not with WebDriver polling: each WebDriver command takes tens of milliseconds.
- For a tap that must land at a given moment (Undo at 4 s), measure the time with the page's
  clock (`toast.watch()`, `toast.age()`) and tap natively (`tapPoint()` before the wait,
  `tapAt()` after it): a WebDriver click can take over a second to land.
- Check saved data with `checkVault(pullAppFile('vaults/E2E.fevlock'))`, not only through the
  UI.
- Make every secret a test types contain `CANARY-` (`CANARY-entry-5c1d`), so the secret scan
  looks for it. Never send it to the device in an adb shell command: adbd logs the command,
  and the scan reports it.
- Find elements with `byTestId()`; switch to the native context (`inNative()`) only for system
  UI such as the file picker.
- Assert with `expect(...)` from WebdriverIO: it retries until the condition holds or
  `waitforTimeout` (10 s) passes, so tests need no sleeps to wait for the app. Use a fixed
  pause only where time is the point: to check that something does not happen, or to let
  one of the app's time rules pass.
