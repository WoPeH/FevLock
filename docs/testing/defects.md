# Open defects and improvements

Defects and improvements found and not yet done. A defect leaves this list when the fix and
its regression test are committed; fixed defects are recorded in the phase notes of
[android-e2e-plan.md](android-e2e-plan.md). An improvement is a gap in the stories rather than
a break from them; it leaves the list when the owner decides on it.

| ID | Type | Story | Found | Platform |
|---|---|---|---|---|
| I-01 | Improvement | US-02 AC 9, US-16 AC 10–11 | 2026-12-13, AutoQA work | Android |
| I-02 | Improvement | US-17 AC 5 | 2026-12-15, spike SP7 | Android 10 and later |

No defects open. Fixed: D-01 (part 3e); D-02 to D-06 (part 4b); D-07 (part 5a); D-08 to D-10
(part 5b); D-11 and D-12 (part 5c).

## I-01 — A vault in app storage cannot be opened again after Open another vault

**Steps**
1. Create a vault on the phone (Create new vault): it is stored in app storage (US-16 AC 10).
   Add an entry.
2. Put any other vault file in Downloads, for example with ⋮ → **Save a copy…**.
3. Lock. On the unlock screen tap **Open another vault**, pick the file from Downloads and
   unlock it.
4. Lock. Try to get back to the vault from step 1.

**Expected:** some way to open the vault from step 1 again.

**Actual:** **Open another vault** shows the system picker, which lists shared storage such as
Downloads but never FevLock's app storage. **Create new vault** makes a new, empty vault (with
the same name the file becomes "… (2)"). The vault from step 1 stays on the phone, unchanged,
but the app cannot open it; changes made after its last saved copy are out of reach.

**Why it is not a defect:** no story covers returning to an app-storage vault. US-02 AC 9 makes
the picked file the remembered vault, and US-02 leaves "a list of several recent vaults" out of
scope.

**Suggestion:** when app storage holds other vaults, **Open another vault** first shows them
("Vaults on this phone") with **Browse files…** for the picker.

**Status:** open; waiting for the owner's decision.

## I-02 — Save it here again cannot bring back a deleted picker file on Android 10 and later

**Steps**
1. Open a vault from Downloads and unlock it.
2. Delete the file in the Files app, then change an entry in FevLock.
3. Tap **Save it here again**.

**Expected:** the file is written again where it was.

**Actual:** nothing visible happens: the banner stays and no file is made. Deleting the file
ends the address FevLock holds, and FevLock's permission with it; a file put back at the same
path gets a new address (SP7). On Android 9 the address is the path, and **Save it here again**
writes the file again.

**Why it is not a defect:** US-17 AC 5 was written for files with a path; on Android the
system picker is the only way to a new file.

**Suggestion:** on Android, **Save it here again** opens the "create file" picker in the same
folder with the old file name (one more tap), or the banner offers only **Save a copy as…**.

**Status:** open; waiting for the owner's decision.
