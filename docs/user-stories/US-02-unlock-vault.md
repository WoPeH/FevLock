# US-02 — Unlock a vault

**Priority:** Must

## User story
As a **returning user**, I want to **unlock my vault with my master password**,
so that **I can get to my entries**.

## Acceptance criteria
1. **Given** I have opened a vault before, **when** the app starts, **then** the unlock screen shows that vault's name (read from the app config, TD-04) and the password field has focus.
2. **Given** I type the correct master password, **when** I press Enter or **Unlock**, **then** the vault opens and the entry list appears with a smooth transition.
3. **Given** I type a wrong password, **then** the field shakes, the message "Wrong master password" appears, and the field is cleared and focused again.
4. **Given** the remembered vault file no longer exists (or on Android, its permission was lost), **then** the unlock screen says "Vault file not found" and offers **Open another vault** and **Create new vault**. If a recovery copy for this vault exists (found through the vault id in the app config), it also offers **Save recovery copy as…** (TD-02).
5. **Given** the selected file has no valid FevLock header, or its key-derivation settings are outside the safe limits, **then** I see "This file can't be opened as a FevLock vault".
6. **Given** the file was made with a newer FevLock format version, **then** I see "This vault was made with a newer version of FevLock".
7. **Given** the file uses a key-derivation or cipher type this version does not know, **then** I see "This vault uses settings this version of FevLock doesn't support".
8. **Given** any of the errors in 4–7, **then** the file is not changed.
9. **Given** I am on the unlock screen, **when** I choose **Open another vault** and pick a file, **then** that file becomes the remembered vault. On Android the file is picked with the system file picker (see US-16); when the app stores other vaults, a list of them comes first (see US-18).
10. **Given** the key is being derived, **then** a progress indicator is shown and the UI does not freeze. Unlock takes **about 1 second or less on a mid-range Android phone** (checked in spike S1).
11. **Given** a recovery copy exists for this vault (US-17), **when** I unlock, **then** it is compared with the vault file using the nonce rules in TD-02:
    - **Same version:** nothing is asked.
    - **Recovery copy is newer:** "Restore unsaved changes from <date, time>?" with **Restore** / **Discard**.
    - **Both were changed:** "Unsaved changes from <date, time> were found, but the vault was changed since." with **Restore anyway** / **Save as a copy** / **Discard**.

## UI notes
- Same centred card style as US-01: app logo, vault name, one password field, one button.
- The app remembers only the vault **location**, never the password.
- A damaged or changed vault body cannot be told apart from a wrong password, so both show "Wrong master password" (TD-01).

## Out of scope
Biometric unlock, key files, a list of several recent vaults.
