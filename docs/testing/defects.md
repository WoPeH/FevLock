# Open defects and improvements

Defects and improvements found and not yet done. A defect leaves this list when the fix and
its regression test are committed; fixed defects are recorded in the phase notes of
[android-e2e-plan.md](android-e2e-plan.md). An improvement is a gap in the stories rather than
a break from them; it leaves the list when the owner decides on it.

| ID | Type | Story | Found | Platform |
|---|---|---|---|---|
| I-02 | Improvement | US-17 AC 5 | 2026-12-15, spike SP7 | Android 10 and later |

No defects open. Fixed: D-01 (part 3e); D-02 to D-06 (part 4b); D-07 (part 5a); D-08 to D-10
(part 5b); D-11 and D-12 (part 5c). Decided: I-01 became US-18 AC 1–9 (done in part 18a), I-02
US-18 AC 10–16.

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

**Status:** decided: US-18 AC 10–16, to be built in part 18b.
