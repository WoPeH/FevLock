# Open defects and improvements

Defects and improvements found and not yet done. A defect leaves this list when the fix and
its regression test are committed; fixed defects are recorded in the phase notes of
[android-e2e-plan.md](android-e2e-plan.md). An improvement is a gap in the stories rather than
a break from them; it leaves the list when the owner decides on it.

| ID | Type | Story | Found | Platform |
|---|---|---|---|---|
| I-01 | Improvement | US-02 AC 9, US-16 AC 10–11 | 2026-12-13, AutoQA work | Android |

No defects open. Fixed: D-01 (part 3e); D-02 to D-06 (part 4b).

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
