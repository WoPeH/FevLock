# US-01 — Create a new vault

**Priority:** Must

## User story
As a **new user**, I want to **create an encrypted vault protected by a master password**,
so that **I have a safe place to store my passwords**.

## Acceptance criteria
1. **Given** no vault has been opened before, **when** the app starts, **then** a welcome screen shows two actions: **Create new vault** and **Open existing vault**.
2. **Given** I choose *Create new vault*, **when** I enter a vault name, choose where to save it (desktop only), type a master password twice and press **Create**, **then** the vault file is created and opened, and an empty entry list is shown.
3. **Given** the two passwords do not match, **then** *Create* is disabled and an inline message says "Passwords don't match".
4. **Given** the master password is shorter than 8 characters, **then** *Create* is disabled and a hint shows the minimum length.
5. **Given** I type a master password, **then** a strength indicator (Weak / Fair / Strong, scored with `zxcvbn`, see TD-04) updates as I type.
6. **Given** the strength is *Weak*, **then** a warning is shown, but *Create* stays enabled (the 8-character minimum is the only hard rule).
7. **Given** a file already exists at the chosen location, **when** I press *Create*, **then** I am asked to confirm before it is overwritten.
8. **Given** the vault was created, **when** I restart the app, **then** this vault is remembered (see US-02).

## Security notes
- The vault uses the FevLock format in [TD-01](../technical-decisions.md#td-01--vault-file-format): **Argon2id** key derivation and **XChaCha20-Poly1305** encryption. The file extension is `.fevlock`.
- The master password is never stored or logged. Key material is wiped from memory on lock or close (`zeroize`).
- Saving follows [TD-02](../technical-decisions.md#td-02--saving-the-vault).

## UI notes
- One centred card on a dark background, with nothing else on screen.
- Password fields have a show/hide (eye) toggle.
- **On Android**, new vaults are stored in app-private storage, so there is no "choose location" step. A one-time banner then suggests **Save a copy** for a backup (US-16).

## Out of scope
Key files, password hints, password recovery, changing the master password.
