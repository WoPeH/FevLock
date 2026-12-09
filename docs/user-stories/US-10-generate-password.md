# US-10 — Generate a password

**Priority:** Must

## User story
As a **user**, I want to **generate a strong random password**,
so that **I don't reuse or invent weak passwords**.

## Acceptance criteria
1. **Given** the add or edit form is open, **when** I click **Generate** next to the password field, **then** a small popover opens (on Android, a bottom sheet) with a password already generated.
2. **Given** the generator opens, **then** the defaults are: **20 characters**, with **A–Z**, **a–z**, **0–9** and **symbols** all on.
3. **Given** the generator is open, **then** I can change the length with a slider (**8–64**) and turn each of the four character sets on or off. At least one set must stay on: the last active toggle cannot be turned off.
4. **Given** I change any option or click **Regenerate**, **then** the preview updates at once.
5. **Given** I click **Use password**, **then** the password field is filled and the popover closes.
6. **Given** a password is generated, **then** it is created in the Rust core from a cryptographically secure random source (`OsRng`) and contains at least one character from every set that is on.
7. **Given** I open the generator again, **then** it starts from the defaults. Options are not saved (there are no settings in the MVP).

## UI notes
- The generated password is shown in the UI. This is one of the allowed cases in TD-03.
- The preview uses a monospace font. Digits and symbols get a slightly different colour so the password is easier to read.

## Out of scope
Passphrases (word lists), excluding look-alike characters, saved generator profiles.
