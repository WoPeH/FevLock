# Glossary

Plain explanations of the words used in FevLock's documents.

## The project

| Term | Meaning |
|---|---|
| **Vault** | The encrypted file that holds the passwords. One master password opens it |
| **Master password** | The one password that unlocks the vault |
| **Entry** | One saved login: title, username, password, website and notes |
| **Recovery copy** | A spare copy of the vault in FevLock's private folder. If saving to the real file fails, the latest changes are still there, and the next unlock offers to restore them |
| **Picker file** (picked file) | A vault file opened through Android's file picker (for example in Downloads), rather than one in the app's own folder |
| **User story** (US-01 … US-18) | A short description of something a user wants to do, and why: "As a user, I want to copy a password with one click, so that I can paste it without showing it on screen." Each story has its own file in [user-stories/](user-stories/README.md) |
| **Acceptance criterion** (AC) | One concrete, testable rule inside a user story. "US-08 AC3" means rule 3 of story 8. Test names start with it, so a search for "US-08 AC3" finds the test |
| **Given / When / Then** | The format of the acceptance criteria: the starting situation, the action, the expected result |
| **Must / Should** | A story's priority. Must is needed for the first version; Should is wanted but could wait |
| **MVP** (minimum viable product) | The smallest version of the app that is worth using. The stories describe FevLock's MVP |
| **Technical decision** (TD-01 … TD-04) | A recorded choice about how the app is built, with the reasons ([technical-decisions.md](technical-decisions.md)) |
| **Spike** | A short experiment done before the real work, to find out whether a risky idea works at all. The experiment's code is thrown away; only the result is kept. S1–S4 were about the app (for example, how long unlocking takes on a real phone). SP1–SP7 were about the test automation (for example, whether tests can drive Android's file picker) |
| **Testability task** (T1 … T5) | A change to the app that makes it easier to test, such as a separate test build |
| **Defect** (D-01 …) | A bug: the app does not do what a story says |
| **Improvement** (I-01, I-02) | A gap found while testing: the app does what the stories say, but something useful is missing. Both became story US-18 |

## Testing

| Term | Meaning |
|---|---|
| **End-to-end (E2E) test** | A test of the whole app as a user sees it: the real app on a (virtual) phone, from the screen down to the saved file |
| **Unit test, component test** | A test of one small piece on its own: a Rust function, or one screen of the UI with the rest faked |
| **Property test** | A unit test that tries many random inputs and checks that a rule holds for all of them, for example "anything saved can be loaded back unchanged" |
| **Smoke tests** | A short set of tests that checks the main path still works: create a vault, unlock, add, delete. Quick enough to run on every change |
| **Regression test** | A test that fails if a fixed bug comes back. The *regression suite* is the full set of tests, run to make sure nothing that used to work has broken |
| **Release gate** | Checks a release build must pass before it is shared. Here: no internet permission, cannot be debugged, screenshots blocked, no cloud backup |
| **Manual check** | A check done by a person by hand, for things a test on an emulator cannot judge, such as whether the recent-apps view hides the vault on a real phone |
| **Suite, tag** | A suite is a named group of tests. A tag such as `@smoke`, `@slow` or `@security` in a test's title puts it in a group, so a run can pick it |
| **Grep** | A filter on test titles: a run with the grep `@smoke` or `US-08` runs only the tests whose titles match |
| **`@slow`, `@timing`** | `@slow` tests wait for real app timers (30 s, 60 s). `@timing` tests must act within a short app timer, such as tapping Undo within 5 s, so they depend on how fast the machine is |
| **Flaky test** | A test that sometimes passes and sometimes fails with no change to the app |
| **Test oracle** | The source of truth a test compares against. Here it is `check_vault`, a small tool that opens the saved vault file outside the app, so the app is not judged only by its own screen |
| **Canary** | A marker hidden in test data so a leak is easy to spot. Every password the tests make up contains `CANARY-`; finding that text in a log or a file means a password leaked |
| **Secret scan** | The search for canaries in the device's log and files, after every test |
| **Seeding** | Putting test data (a vault, the app's settings) straight onto the device before a test, without going through the screens |
| **Screen object** | Test code that knows one screen: where its elements are and how to use them. Tests call `unlock.unlockWith(password)` instead of repeating those details. Often called a page object |
| **Test hook, `data-testid`** | A fixed name on a screen element, there only for tests, so tests keep working when the look changes ([ui-test-hooks.md](ui-test-hooks.md)) |
| **Traceability matrix** | The table that links each acceptance criterion to the test or check that covers it ([traceability.md](testing/traceability.md)) |
| **Evidence** | What a failed test leaves for diagnosis: a screenshot, the page's HTML, Android's view tree and the device log |
| **Fault injection** | Causing a problem on purpose to test how the app handles it, for example making the vault's folder read-only so a save fails |

## Android and tools

| Term | Meaning |
|---|---|
| **Hybrid app** | An app whose screens are a web page shown inside a native app. FevLock's screens are HTML in Android's WebView; the file picker, the back button and the clipboard are native Android |
| **WebView** | The browser engine Android apps use to show web pages inside the app. It is updated through Google Play, separately from Android |
| **Context (native, web)** | Which side of a hybrid app a test talks to: Android's own screens, or the web page inside the WebView. Tests switch between the two |
| **APK** | The Android app file that gets installed |
| **API level** | Android's version number for developers. API 28 is Android 9; API 37 is Android 17 |
| **Emulator, AVD** | An emulator is a virtual Android phone on the computer. An AVD (Android Virtual Device) is one configured virtual phone |
| **adb** (Android Debug Bridge) | The command-line tool that talks to a device: installs apps, copies files, reads the log |
| **logcat** | Android's system log |
| **System file picker** (SAF) | Android's own "open file" and "save file" screens. Apps use them to reach files outside their private folder |
| **FLAG_SECURE** | An Android setting that blocks screenshots of an app and hides its content in the recent-apps view |
| **ANR** ("isn't responding") | The dialog Android shows when an app does not respond for 5 s. On a slow emulator it can appear for system apps too |
| **Appium, UiAutomator2** | Appium is an open-source tool that drives mobile apps for tests, like a remote control. UiAutomator2 is its driver for Android |
| **WebdriverIO, Mocha** | WebdriverIO is the JavaScript library the tests (written in TypeScript) use to talk to Appium. Mocha organises the tests (`describe`, `it`) |
| **Chromedriver** | The helper Appium uses to control the web page inside the WebView |
| **Tauri, Svelte** | Tauri packages FevLock's web UI and Rust code as a desktop and Android app. Svelte is the UI framework |
| **Rust** | The language of FevLock's core: the vault file, encryption, saving and search |
| **Argon2id, XChaCha20-Poly1305** | The methods FevLock uses to turn the master password into a key, and to encrypt the vault with it |
| **CI** (continuous integration) | Tests that run by themselves on a server when code is pushed. Here: GitHub Actions |
| **Workflow, job, runner** | A GitHub Actions workflow is the script for an automated run. It is split into jobs, and each job runs on a runner: a fresh virtual machine |
