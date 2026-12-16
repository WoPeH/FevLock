# FevLock — Technical Decisions (MVP)

How FevLock is built and why. These decisions cover the first version of the app, the MVP
(minimum viable product: the smallest version worth using). Terms are explained in the
[glossary](glossary.md).

| ID | Topic |
|----|-------|
| [TD-01](#td-01--vault-file-format) | Vault file format |
| [TD-02](#td-02--saving-the-vault) | Saving the vault (desktop, Android, change detection, `.bak`) |
| [TD-03](#td-03--ui-stack-and-security-boundary) | UI stack, security boundary, search, keyboard shortcuts |
| [TD-04](#td-04--smaller-decisions) | Platforms, config, password strength, names, single instance, timers |
| [Spikes](#spikes--early-experiments) | Short experiments on real devices, done before the work that depended on them |

---

## TD-01 — Vault file format

**Decision:** FevLock uses its own encrypted file format (`.fevlock`). It is not compatible with KeePass KDBX.
**Why:** it is simpler to build and test, has no legacy options, and lets us choose modern crypto with safe defaults.
KDBX import/export can come later as a separate feature.

### File layout

```
┌──────────────────────────────── header (plain, but authenticated) ────────────────────────────────┐
│ magic "FEVLOCK\0" (8 B) │ format version u16 │ vault id (16 B) │ KDF id │ KDF params │ salt (32 B) │
│ cipher id │ nonce (24 B) │ parent nonce (24 B)                                                     │
├─────────────────────────────────────── body (encrypted) ──────────────────────────────────────────┤
│ ciphertext of the vault payload + Poly1305 tag (16 B)                                       │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
```

| Part | Choice |
|------|--------|
| Vault id | Random UUID made when the vault is created. It **never changes** for this file. It names recovery copies (TD-02) and is stored in the app config (TD-04). "Save a copy" gives the copy a **new** id |
| Key derivation | **Argon2id**. Defaults: memory 64 MiB, iterations 3, parallelism 1 (chosen from spike S1, see below). Output: 32-byte key |
| Encryption | **XChaCha20-Poly1305** (AEAD). The whole header is passed as *associated data*, so any change to the header makes decryption fail |
| Nonce | 24 random bytes, **new on every save**. It also identifies the file version for change detection (TD-02) |
| Parent nonce | The nonce of the version this save replaced (all zeros for the first save). It links each version to the one before, so FevLock can tell which of two files is newer (recovery rules in TD-02) |
| Salt | 32 random bytes, made when the vault is created. It stays the same until the master password changes (not in the MVP) |
| Payload | UTF-8 JSON (serde) with its own `payload_version` for future migrations |
| Randomness | OS CSPRNG (`OsRng` / `getrandom`) |

### Reading a file (in this order; the file is **never changed** when any step fails)

| Check | Result if it fails |
|-------|--------------------|
| Magic bytes are `FEVLOCK\0` and the header can be parsed | "This file can't be opened as a FevLock vault" |
| Format version is supported | "This vault was made with a newer version of FevLock" |
| KDF id and cipher id are known | "This vault uses settings this version of FevLock doesn't support" |
| KDF params are within safe limits: memory 8 MiB–1 GiB, iterations 1–10, parallelism 1–8 | "This file can't be opened as a FevLock vault". This stops a crafted file from freezing the app or using all its memory |
| Decryption succeeds | "Wrong master password". A damaged or changed body looks the same as a wrong password; this is expected with AEAD |

### Argon2 parameters and devices
The KDF params are stored in the vault file, so a vault made on a fast desktop costs the same to unlock on a phone.
The defaults must therefore fit the **slowest target: a mid-range Android phone**, with unlock in about 1 s (US-02).
If spike S1 shows the defaults are too slow, use one of the OWASP alternatives (46 MiB / t=1 / p=1 or 19 MiB / t=2 / p=1).

**Spike S1 result (2026-12-11, Samsung Galaxy S23 FE, release build, 8 CPU threads):**

| Params | Time |
|---|---|
| 64 MiB, t=3, p=4 (first default) | 0.17 s |
| 64 MiB, t=3, p=1 | 0.16 s |
| 46 MiB, t=1, p=1 | 0.06 s |
| 19 MiB, t=2, p=1 | 0.03 s |

A full unlock took 0.20 s. The `argon2` crate (0.5) runs the lanes one after another, so
p=4 costs as much as p=1 with no gain. **Final default: 64 MiB, t=3, p=1.** It stays well
under 1 s on this phone, which leaves room for slower budget phones. Vaults keep the params
they were created with.

### Payload (decrypted)

```json
{
  "payload_version": 1,
  "name": "Personal",
  "saved_at": "2026-12-08T14:32:00Z",
  "default_group_id": "uuid-1",
  "groups":  [{ "id": "uuid-1", "name": "General" }],
  "entries": [{
    "id": "uuid", "group_id": "uuid",
    "title": "GitHub", "username": "dev@mail.com", "password": "…",
    "url": "https://github.com", "notes": "",
    "favorite": false,
    "created": "2026-12-08T10:00:00Z", "modified": "2026-12-08T10:00:00Z"
  }]
}
```

- `saved_at` is the time of the save. It is shown in recovery questions ("unsaved changes from 8 Dec, 14:32").
- `default_group_id` marks the **default group** (TD-04). The group is found by this id, never by its name.
- Payload repair on load: if `default_group_id` does not point to an existing group, a group named "General" is created and becomes the default. Entries with an unknown `group_id` are moved to the default group. The repair is written on the next save.

### Memory
The derived key and decrypted data use `zeroize` / `secrecy` types and are wiped on lock or close.
The key stays in memory while the vault is unlocked, so saving does not run Argon2 again.

### Crates
`argon2`, `chacha20poly1305`, `rand` / `getrandom`, `zeroize`, `secrecy`, `serde` + `serde_json`, `uuid`, `time`, `zxcvbn`.

---

## TD-02 — Saving the vault

Every change is saved at once (no Save button). Saves run **one at a time**. Changes made during a save go into the next save.

### Steps for every save
1. Serialize and encrypt the whole payload in memory with a **new nonce**. Set **parent nonce** to the nonce of the version on disk, and `saved_at` to now.
2. **Change check:** read only the header of the file on disk. If its nonce is not the one FevLock last read or wrote, the file was changed outside the app. Do **not** write; go to the conflict flow in US-17.
3. Write using the strategy for the file's location (A or B below).
4. Remember the new nonce.

### A) Normal file path (desktop, and vaults in Android app-private storage)
1. Write `<name>.fevlock.tmp` and fsync it.
2. **Copy** the current vault to `<name>.fevlock.bak`, replacing the old `.bak`.
3. Rename `.tmp` over the vault (an atomic replace). On Linux and macOS, also fsync the folder.

A crash at any step leaves a complete vault file (old or new) on disk.
If a `.tmp` file is left over from a crash, it is ignored and deleted at the next save.

### B) Android: a file opened with the system picker (`content://` URI, SAF)
Temp files and rename do not work on a content URI, so:
1. When the file is opened, take a **persistable read/write permission** and remember the URI (TD-04).
2. On save, first write the new encrypted bytes to the vault's **recovery copy** (see below) using strategy A. This copy is the safety net.
3. Open the URI in `"wt"` (write + truncate) mode through `ContentResolver`, write all bytes, flush and close.
4. **Read the file back and compare** its hash with the bytes written. Some providers ignore truncate and leave the file too long; this check catches that.
5. If step 3 or 4 fails, or the permission was lost (file moved or deleted in its provider), show a save error (US-17). Nothing is lost, because the private copy from step 2 has the latest data.

This needs a small Kotlin plugin (`ContentResolver`). Checked in spike S3 (result below the
spike table).

### Recovery copies
A recovery copy is a normal `.fevlock` file (same key) at `<app data>/recovery/<vault id>.fevlock`. It is written:
- when a save fails and the vault is about to auto-lock (US-17 AC 4), and
- on every save of an Android picker file, before the content URI is written (B, step 2).

**At unlock**, if a recovery copy with this vault's id exists, FevLock decrypts it and compares it with the vault file:

| Case | Meaning | What happens |
|------|---------|--------------|
| Recovery **nonce** = vault nonce | Same version | Nothing to do (the normal state for Android picker files) |
| Recovery **parent nonce** = vault nonce | The recovery copy is the **next** version of this file, so it is newer | "Restore unsaved changes from *saved_at*?" → **Restore** / **Discard** |
| Anything else | The vault file was also changed after the recovery copy was made | "Unsaved changes from *saved_at* were found, but the vault was changed since." → **Restore anyway** (overwrites the other changes) / **Save as a copy** / **Discard** |

**Restore** saves the recovery data to the vault as a normal save. After Restore or Discard, the recovery copy is deleted, except after a Restore of an Android picker file: that save has just written the copy again (B, step 2), and it stays as the safety net.
If the vault file is missing but its recovery copy exists (found through the vault id in the app config), the unlock screen also offers **Save recovery copy as…** (US-02).

### Copies
"Save a copy as…" (US-16, US-17) writes the current data with a **new vault id** and no parent, so a copy never shares recovery copies with its original.
**Save it again…** (US-18 AC 11, Android) is not a copy: it writes the same vault, with its vault id, to a new picker file, which becomes the vault's place.
A copy made outside FevLock (for example with a file manager) keeps the same id. The nonce rules above still stop a wrong restore, because the nonces do not match.

### `.bak` and deleted data (privacy note)
`.bak` holds the vault **as it was before the last save**. After you delete an entry (or change a password), the old data stays in `.bak` until the next save replaces it.
`.bak` is encrypted with the same master password, so only someone who knows it can read the old data. Even so, "deleted" does not mean removed from disk at once.
FevLock also cannot control copies made by sync tools, OS backups or file-history features.

---

## TD-03 — UI stack and security boundary

**Decision:** **Tauri 2** is the app shell for desktop (Windows, macOS, Linux) and **Android**. The UI is **Svelte 5 + TypeScript**. All vault logic lives in a pure Rust crate, `fevlock-core`.

**Why:**
- It is the most mature way to ship **one codebase to desktop and Android** from Rust. Small binaries, system webview, and a plugin API for native Kotlin code (SAF, clipboard, `FLAG_SECURE`).
- The design goals (US-14, US-15) are easiest to reach with CSS and Svelte transitions.
- Rust-native UI options (Dioxus, Slint, egui) were considered. Their mobile support and animation tools are less mature, and those are the riskiest parts of this app.

### Structure
```
FevLock/
├── crates/fevlock-core/   # vault format, crypto, saving, entries, groups, search, generator, strength (pure Rust)
├── src-tauri/             # Tauri app: commands, timers, clipboard, config, single instance
│   └── gen/android/       # Android project; FevLockPlugin.kt: clipboard, SAF file access (FLAG_SECURE in MainActivity.kt)
└── ui/                    # Svelte 5 frontend
```

### Security boundary
The webview is **less trusted** than the Rust side. Rule: **the UI never receives a stored password unless the user asks to see it.**

| Data sent to the UI | Contents | Used by |
|---------------------|----------|---------|
| `EntrySummary` | id, group id, title, username, domain, favorite, modified | List, search results (US-04, US-11) |
| `EntryDetail` | summary + URL, notes, created, `has_password` (bool) | Details panel, edit form (US-06, US-07) |
| Revealed password | one password, only on request | Eye icon (US-06, US-07) |

**Allowed cases** where a password exists in the webview:
1. **Reveal:** the user clicks the eye in the details panel or the edit form.
2. **A new password typed** by the user in the add/edit form. It starts in the UI anyway.
3. **Generator output:** the preview and "Use password" (US-10). The user has to see it.
4. **The master password** typed on the create/unlock screens, and sent for the strength check (TD-04). It goes to Rust and the field is then cleared.

**Never in the webview:** stored passwords in lists or search results, pre-filled edit forms, the derived key, or anything copied to the clipboard. Copying is done entirely in Rust.

The edit form uses an **"unchanged" password state** (US-07). Save sends `password: Unchanged | Set(value)`.
The UI drops revealed and typed passwords from its state as soon as they are no longer shown. JS strings cannot be wiped, which is why the design keeps exposure as small as possible.

Tauri capabilities are kept to the minimum: no remote URLs, strict CSP, only FevLock's own commands. Devtools are off in release builds.

### Search
Search runs in **`fevlock-core`** over the decrypted vault in memory (title, username, URL, notes). The UI sends the query and gets back `EntrySummary` items plus match positions for highlighting. Notes never go into the list.
The 50 ms target in US-11 includes the round trip between UI and Rust. Each query has a sequence number, so a late result never replaces a newer one.

### Keyboard shortcuts (desktop)
`Ctrl` on Windows/Linux, `Cmd` on macOS.

| Shortcut | Action | Works when |
|----------|--------|------------|
| `Ctrl+N` | New entry (US-05) | Always (vault open) |
| `Ctrl+F` | Focus search (US-11) | Always |
| `Ctrl+L` | Lock (US-03) | Always |
| `Ctrl+E` | Edit selected entry (US-07) | Focus not in a text field |
| `Ctrl+B` | Copy username (US-09) | Entry list has focus |
| `Ctrl+C` | Copy password (US-09) | Entry list has focus **and** no text is selected. Otherwise it is the normal text copy |
| `Esc` | Close panel / clear search / cancel form | Always |
| `↑` `↓` `Enter` | Move selection / open details (US-04) | Entry list has focus |

Rules:
- One global `keydown` handler in the UI calls `preventDefault()` for these keys, so the webview's defaults do not run.
- Webview defaults are also turned off: find bar, new window, print, reload (`F5` / `Ctrl+R`), zoom (`Ctrl` `+`/`-`) and the browser context menu. On Windows, set WebView2 `AreBrowserAcceleratorKeysEnabled = false`.
- Inside text fields the normal editing keys (`Ctrl+C/V/X/A/Z`) work as usual.
- Checked on Windows in spike S4 (result below the spike table).

### Testing
- `fevlock-core`: unit tests plus property tests (save/load round trip, tamper detection, wrong password, header limits, conflict detection).
- UI: component tests (Vitest).
- Android: end-to-end tests with Appium + WebdriverIO on an emulator (the AutoQA project in `autoqa/`), plus a short manual checklist on a real phone. Desktop end-to-end tests through WebDriver (`tauri-driver`) can follow later. See [testing/test-strategy.md](testing/test-strategy.md).

---

## TD-04 — Smaller decisions

| Topic | Decision |
|-------|----------|
| **Platforms** | Desktop: Windows, macOS, Linux. Mobile: **Android only**, Android 9 (API 28) or newer, with **Android System WebView 105 or newer**. The WebView updates through Google Play, separately from Android; Android 9 shipped with WebView 69, which can't run the UI (it is built for ES2022; `:has()` needs 105). In every story, "mobile" means Android. iOS is out of scope |
| **App config** | `config.json` in the Tauri app config folder (on Windows `%APPDATA%\<app id>\`). It holds: the last vault location (file path, or content URI on Android), its **vault id** and display name, and the desktop window size and position. **Never secrets.** If the file is missing or broken, it is ignored and the welcome screen is shown |
| **Master password strength** | The `zxcvbn` crate in Rust. Score 0–1 = Weak, 2 = Fair, 3–4 = Strong. The UI calls it with a 150 ms debounce. The only hard rule is a minimum of 8 characters. A Weak password shows a warning but is allowed |
| **Group names** | Leading and trailing spaces are removed, 1–64 characters, and names must be **unique ignoring case** ("Work" and "work " are the same) |
| **Default group** | Every vault has exactly one default group, marked by `default_group_id` in the payload (TD-01). A new vault names it "General". It **can be renamed** (the usual name rules apply) but **cannot be deleted**. It is listed first in the sidebar, and the other groups follow A–Z. New entries go to it when no group is selected, and entries from a deleted group move to it |
| **Android backup** | **Cloud and ADB backup: off.** Set `android:allowBackup="false"` and, for Android 12+, `android:dataExtractionRules` with `<cloud-backup>` excluding everything. On Android 12+, `allowBackup="false"` alone does not stop device-to-device transfer. **Device-to-device transfer: on** for vault files and `config.json` only (set `<device-transfer>` explicitly; recovery copies are left out). Everything transferred is encrypted or holds no secrets, so moving to a new phone brings the vault along. To keep a backup elsewhere, the user uses **Save a copy…** (US-16) |
| **Single instance** | Desktop: `tauri-plugin-single-instance`. A second launch brings the running window to the front, so two processes never write the same vault. Android: one activity (`singleTask`) |
| **Timers** | Auto-lock, background lock and clipboard clearing run on the Rust / native side, not in JS, because webview timers are slowed down or paused in the background |

---

## Spikes — early experiments

A spike is a short experiment that answers one risky question before real work depends on
the answer. Its code is thrown away; only the result is kept. These four were planned for
the first week, each as a short test on real devices. All four have been run (✓).
The S1 result is in [TD-01](#argon2-parameters-and-devices), where it set the key-derivation
settings; the S2, S3 and S4 results follow the table.

| ID | What to check | Affects |
|----|---------------|---------|
| **S1** ✓ | Argon2 unlock time with the default params on a **mid-range Android phone** (release build). Target: about 1 s. Also check whether the `argon2` crate really uses several threads for `p=4`. If it does not, `p > 1` only adds time, so use `p=1`. Choose the final defaults from the results | TD-01, US-02 |
| **S2** ✓ | Android clipboard: can FevLock clear the clipboard while in the background (Android 10+)? Does `EXTRA_IS_SENSITIVE` hide the preview (Android 13+)? How reliable is the 30 s timer in the background? | US-09, US-03 |
| **S3** ✓ | SAF save (TD-02 B) with local storage (Downloads): truncate behaviour, read-back check, and whether the permission survives a reboot. Cloud providers (Google Drive and others) are not checked: they are out of scope. The read-back check catches a provider that ignores truncate | TD-02, US-16, US-17 |
| **S4** ✓ | Shortcut interception and turned-off webview defaults in WebView2 (Windows), WebKitGTK (Linux) and WKWebView (macOS) | TD-03, US-14 |

**Spike S2 result (2026-12-12, Android 17 emulator and Samsung Galaxy S23 FE, release build):**

- In the background Android 10+ refuses to let FevLock read **or clear** the clipboard,
  but it may still write to it. So FevLock writes an empty (sensitive) clip over its copy,
  then clears. This worked on both devices.
- Clearing in the foreground must not read the text: Android 17 then shows "FevLock pasted
  from your clipboard", even for FevLock's own copy. FevLock recognises its copy from the
  clip's description instead: a random marker, or a clip made within 2 s of its copy. The
  2 s rule is needed because the emulator mirrors the clipboard to the computer and writes it
  back as a new "host clipboard" clip, and phone clipboard managers may do the same.
- `EXTRA_IS_SENSITIVE` works: Gboard's clipboard panel shows the copy as dots.
- The 30 s timer and the 30 s background lock both fired in the background. Coming back
  after Android froze the app locks the vault as well (checked with the wall clock on
  `onResume`).

**Spike S3 result (2026-12-12, Android 17 emulator and Samsung Galaxy S23 FE, release build):**
a vault file in Downloads, opened with the system picker, saves with strategy B (recovery
copy, "wt", read-back check) and keeps its permission after a phone restart. Deleting the
file while the vault is open gives "moved or deleted", and **Save a copy as…** continues with
a new picker file. Cloud providers were not checked (see the table).

**Spike S4 result (around 2026-12-12, Windows, WebView2, checked by hand):** the shortcuts in
TD-03 work as listed, and the webview defaults stay off: no find bar, new window, print dialog,
reload, zoom or browser context menu. WebKitGTK (Linux) and WKWebView (macOS) were not checked,
since the desktop app has only been run on Windows.