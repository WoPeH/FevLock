# FevLock

[![Android E2E](https://github.com/WoPeH/FevLock/actions/workflows/android-e2e.yml/badge.svg)](https://github.com/WoPeH/FevLock/actions/workflows/android-e2e.yml)

FevLock is a small password manager for desktop and Android, built as a practice project
for **mobile test automation**: the app is what gets tested, and the test suite, test plans
and CI around it are the main point of the project.

**152** Android E2E tests · Android **9 and 17** · **134 of 145** Android acceptance criteria
automated · **12** bugs logged and fixed · CI on GitHub Actions

> [!WARNING]
> **Don't use FevLock for real passwords.** It is a learning project. Its encryption and
> security have not been reviewed or tested by security experts. For real use, choose an
> established password manager that has been independently audited.

![FevLock on Android: the entry list, an entry's details and the password generator](docs/images/android-screens.png)

## Goal

The goal is to practise mobile test automation on an app close to real work, rather than on
a demo login screen. A password manager suits this well. It has to save data safely, keep
secrets out of logs, and work with Android features such as the file picker, the clipboard,
the back button and apps going into the background.

FevLock is also a *hybrid* app: its screens are a web page running inside a native Android
app. Tests have to work in both worlds, the web page and Android's own screens, and switch
between them. This is one of the harder setups to automate, and a common one in real
projects.

## The app

FevLock keeps logins in one encrypted file, the *vault*, which a master password opens. You
can add, edit, delete (with undo), search, group and mark favorite entries, generate
passwords and copy a password, which is wiped from the clipboard after 30 seconds. The vault
locks itself after 5 minutes without use, or after 30 seconds in the background on Android.

It runs on Android 9 and newer, and on Windows. What the app must do is written down as 18
[user stories](docs/user-stories/README.md), each with acceptance criteria: short, testable
rules such as "Undo still works 4 seconds after a delete".

Built with Rust (vault, encryption, saving, search), Tauri 2, Svelte 5 with TypeScript (the
screens) and a little Kotlin (Android's file picker, clipboard and screenshot blocking).

## How it is tested

| Level | What it checks | Tools | Tests |
|---|---|---|---|
| Unit and property tests | The vault file format, encryption, saving, search, password generator | Rust, proptest | 154 |
| Component tests | Each screen and its states, with the Rust side faked | Vitest, Testing Library | 296 |
| **Android end-to-end tests** | The real app on Android emulators, used as a person would use it | Appium (UiAutomator2), WebdriverIO, TypeScript, Mocha | 152 |
| Release gate | The settings of the release build, checked from outside the app | the same, plus Android SDK tools | 6 |
| Manual checks | What only a real phone shows, such as the blank card in recent apps and a vault kept after a phone restart | a phone and a checklist | 4 |

The end-to-end suite is called **AutoQA** and lives in [`autoqa/`](autoqa/README.md). It is
the largest part of the project. What it does:

- **Traces the requirements to tests.** 134 of the 145 acceptance criteria that apply to
  Android are covered by automated tests, end-to-end or lower-level. The other 11, mostly
  about animations, speed and how the app looks, are not automated, and speed on a real phone
  is not checked (see [Limits](#limits)). The
  [traceability matrix](docs/testing/traceability.md) shows the coverage criterion by
  criterion.
- **Works across web and native.** Tests find page elements by stable test ids
  (`data-testid`) and switch to Android's side for the file picker, the back button, Home
  and the clipboard. Swipes and long-presses are real touch gestures.
- **Checks the saved file, not just the screen.** After a change, a test copies the vault
  file off the emulator and opens it with a separate tool, `check_vault`, to see what was
  really saved, so the app is not judged only by what it shows.
- **Looks for leaked passwords after every test.** Every password the tests make up contains
  the marker `CANARY-`. After each test, the device log, the app's files and the Downloads
  folder are copied to the computer and searched for it. One hit fails the run.
- **Tests the oldest and newest supported Android.** Android 17 (API 37) and Android 9
  (API 28), the latter with the oldest web engine the app supports (WebView 105).
- **Waits for states, not the clock.** Tests wait for the app to reach a state rather than
  for a set number of seconds. The few fixed pauses are there when time itself is the point:
  to check that something does *not* happen (no file appears after the file picker is
  cancelled), or to let one of the app's time rules pass. Rules like "locks after 30 seconds
  in the background" are checked on both sides of the limit: still open after 20 seconds,
  locked after 35.
- **Causes problems on purpose.** A read-only folder, or a vault file deleted or changed by
  "another app", checks that FevLock never loses data and tells the user what happened.
- **Leaves evidence when a test fails:** a screenshot, the page's HTML, Android's view tree
  and the device log, saved per test.
- **Keeps personal data safe.** Tests wipe the app's data, so they run only on dedicated test
  emulators, or on a phone whose id is listed on purpose. The test build installs as a
  separate app.
- **Runs in CI on GitHub Actions.** The smoke tests (a short check of the main path) run on
  every push that changes code. A run form starts any mix of test areas, Android versions
  and the release gate by hand. Each run's page shows the results, and the evidence is
  attached to it.

![A push run on GitHub Actions: the Plan, Build and Test jobs](docs/images/ci-run.png)

![The Test job's summary: test totals, the secret scan, and the build and evidence attached to the run](docs/images/ci-summary.png)

### What a test looks like

Shortened from [`specs/us-08-delete-entry.e2e.ts`](autoqa/specs/us-08-delete-entry.e2e.ts).
The test checks both what the user sees and what was saved:

```ts
it('US-08 AC1, AC2: Delete in the details removes the entry at once, saves the vault and offers Undo', async () => {
  const [title] = await entryList.titles();
  await entryList.open(title);

  await details.delete().click();

  // What the user sees
  await expect(details.root()).not.toBeExisting();
  await expect(toast.message('undo')).toHaveText('Entry deleted');
  expect(await entryList.titles()).not.toContain(title);

  // What was saved: the vault file, copied off the phone and opened outside the app
  const saved = savedTitles();
  expect(saved).toHaveLength(19);
  expect(saved).not.toContain(title);
});
```

### Bugs found and fixed

While the tests were written and run, 12 bugs were logged as defects: 11 found by the tests
and 1 by hand on a phone. Each was fixed, and a test now guards against it coming back. Some
examples:

- After **Save a copy as…** the app carried on with the new file, but lost access to it at
  the next restart and said "Vault file not found". Android had given only a temporary
  permission.
- When another app (a sync app, say) changed the vault file, FevLock never noticed. It was
  waiting for an event that Android's WebView does not send.
- On Android 9, with the keyboard open, a tap on **Save** sometimes did nothing: the form
  jumped as the text field lost focus, and the tap landed on something else.
- After **Discard** on unsaved changes, the app asked the same question again at every
  unlock.

Before the defect list was started, 7 earlier problems had already been fixed, found partly
by the tests and partly by hand on a real phone, for example Back leaving the app when it
should have closed the open form. They are not numbered and are described in the notes of
the [test plan](docs/testing/android-e2e-plan.md). The 12 logged bugs are listed in
[defects.md](docs/testing/defects.md), with how each was found and the test that guards it.

## Achievements

- **Over nine in ten Android acceptance criteria automated**, and every criterion traced to
  its test or check in one table.
- **12 bugs logged and fixed**, each now guarded by a regression test.
- **One suite for two Android versions.** The same 152 tests run on Android 9 and Android 17,
  locally and in CI, where a full run of both takes about an hour. Four of them check
  behaviour that differs between the versions (what happens when a picked vault file is
  deleted), so each version skips the ones meant for the other: 1 on Android 17, 3 on
  Android 9.
- **A hybrid app automated end to end.** One framework drives both the web page and
  Android's own screens: file picker, back button, Home, clipboard and app lifecycle.
- **Stable runs on slow machines.** Failures on GitHub's slow runners were traced to their
  causes, such as Android's "isn't responding" dialogs, Google Play updating apps in the
  background on a fresh emulator and Android 17's adb restarting just as boot completes, and
  fixed at the source rather than hidden behind longer timeouts.
- **Security checks in every run.** Each test is followed by a scan for leaked passwords,
  and the release build is checked for its security settings before it is shared.
- **CI that anyone on the project can run.** Smoke tests on every push, and a form to run
  any part of the suite on either Android version, with the release gate as an option. The
  workflow can only read the repository, and its one secret reaches one step.

Coverage like this is hard to reach on a real project. Requirements change often and are not
always written as testable rules. Deadlines leave little time for automation, so it tends to
cover the main paths and stop there. System features such as file pickers, the clipboard and
apps going into the background are hard to automate, so they usually stay manual. And
keeping a traceability table current takes steady effort that is easy to drop. Here the
requirements were written to be testable from the start, the app could be changed to make
it easier to test (test ids, a separate test build), and AI help made each test cheaper to
write.

## Use of AI (AI-augmented test automation)

FevLock and its tests were built with Claude Code, an AI coding assistant by Anthropic. The
AI wrote most of the code. A person set the requirements, made the decisions and checked
every change, and failures were investigated together, on the emulator and on a real phone.

Every change went through the same loop:

1. A short plan with the open choices and a recommendation for each, agreed before work
   started.
2. The change, built together with its tests.
3. A check by hand in the running app, on the emulator and on a real phone.
4. A commit, only after that check passed.

The AI made it possible to build a suite of this size quickly. It did not remove the need to
check its work: some problems were caught only by a person using the app.

## Project layout

| Folder | What is in it |
|---|---|
| [`crates/fevlock-core/`](crates/fevlock-core) | The vault logic in Rust: file format, encryption, saving, search, password generator. Also the test tools `make_test_vault` and `check_vault` |
| [`src-tauri/`](src-tauri) | The app shell (Tauri): what the screens can ask the Rust side to do, timers, clipboard, settings file |
| [`src-tauri/gen/android/`](src-tauri/gen/android) | The Android project, with a small Kotlin plugin |
| [`ui/`](ui) | The screens (Svelte 5, TypeScript) and their component tests |
| [`autoqa/`](autoqa/README.md) | The Android end-to-end tests |
| [`docs/`](docs) | Stories, technical decisions, test strategy and plan |
| [`.github/workflows/`](.github/workflows) | The CI workflow |

## Running it

You need a recent stable Rust, Node.js (22.23.4+, 24.22.1+ or 26.12.1+) and
[Tauri's prerequisites](https://v2.tauri.app/start/prerequisites/) for your system.

```
npm install
npm run dev        # the desktop app, with live reload
cargo test         # Rust unit and property tests
npm test           # UI component tests
npm run check      # type checks for the UI and the tests
```

The Android end-to-end tests also need the Android SDK and an emulator. Setup and all
options are in the [AutoQA README](autoqa/README.md); in short:

```
npm run autoqa:avd -- api37         # create the test emulator (once; needs its system image)
npm run autoqa:setup                # install Appium's Android driver (once)
npm run android:e2e                 # build the test version of the app
npm run autoqa:emulator -- api37    # start the emulator
npm run autoqa:smoke                # the smoke tests, about 2 minutes
npm run autoqa                      # all tests, about 40 minutes
```

Building the app for Android: [docs/android.md](docs/android.md).

## Documents

| Document | What it is for |
|---|---|
| [User stories](docs/user-stories/README.md) | What the app must do: 18 stories with testable acceptance criteria |
| [Technical decisions](docs/technical-decisions.md) | How the app is built and why: file format, saving, security rules |
| [Test strategy](docs/testing/test-strategy.md) | How the app is tested: levels, tools, environments, test data, rules |
| [Android E2E plan](docs/testing/android-e2e-plan.md) | The test work in phases, with what each phase built and found |
| [Traceability matrix](docs/testing/traceability.md) | Every acceptance criterion and the test or check that covers it |
| [Defects](docs/testing/defects.md) | The 12 logged bugs, all fixed, and the improvements that became US-18 |
| [AutoQA README](autoqa/README.md) | Running and writing the Android tests, and how CI works |
| [Android notes](docs/android.md) | Building for Android, where data is kept, the native code |
| [UI test hooks](docs/ui-test-hooks.md) | The test ids the tests use, screen by screen |
| [Glossary](docs/glossary.md) | Plain explanations of the terms in these documents |

## Limits

- **Not security-tested** (see the warning at the top).
- The desktop app has no end-to-end tests. It is covered by the Rust and component tests and
  was checked by hand on Windows; macOS and Linux builds were not tried.
- Real phones are not part of the automated runs. AutoQA needs no changes for one: a phone is
  chosen by its device id, like an emulator. What is missing is a free way to reach a real
  phone from CI (device clouds are paid), so a real phone is checked by hand with a short
  checklist.
- Cloud storage such as Google Drive was not tested, and iOS is not supported.
- Ten tests that depend on the machine's speed (`@timing`) are left out of CI runs by default.
  On GitHub's public runners (4 vCPUs) they mostly pass, but now and then one misses its short
  app timer, more often on a slow runner; on the 2-vCPU runner of the private repository most
  of them failed. They run locally, and the run form can include them.
- Speed on a real phone (unlock time, smooth scrolling, cold start) is not checked. On a
  project it would be an automated check on real phones in a device cloud, which is paid. The
  emulators cannot stand in: GitHub's runners differ from run to run, and the emulator draws
  frames in software, so the figures would show the machine more than the app.

## License

[MIT](LICENSE)
