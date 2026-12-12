# US-16 — Android layout

**Priority:** Must

## User story
As an **Android user**, I want **the same app adapted to my phone screen**,
so that **I can use my vault on the go**.

> Mobile means **Android only** (Android 9 / API 28 or newer, with Android System WebView 105 or newer). iOS is out of scope.

## Acceptance criteria
1. **Given** I unlock the vault on a phone, **then** the entry list is the home screen, with the search field at the top and a **bottom navigation bar**: *All*, *Favorites*, *Groups*.
2. **Given** I tap **Groups**, **then** I see the list of groups. Tapping a group opens its entries.
3. **Given** I tap an entry, **then** its detail screen slides in. The system back gesture or back button returns to the list at the same scroll position.
4. **Given** I am on the list, **when** I tap the floating **+** button, **then** the add form opens as a full-screen sheet (US-05).
5. **Given** I swipe a row **left**, **then** the entry is deleted with undo (US-08). **Given** I swipe a row **right**, **then** its password is copied (US-09).
6. **Given** I long-press a row, **then** a menu opens: *Copy username*, *Copy password*, *Edit*, *Delete*.
7. **Given** any screen, **then** touch targets are at least **48 × 48 dp**, the layout goes edge to edge but keeps content clear of the system bars and display cutouts, and it works from **360 dp** wide in portrait.
8. **Given** the vault is open, **then** the **Lock** button is in the top app bar.
9. **Given** any screen, **then** `FLAG_SECURE` is set: screenshots and screen recording are blocked and the content is hidden in Recents (US-03).
10. **Given** I create a vault, **then** it is stored in app-private storage and saved with the normal strategy (TD-02 A).
11. **Given** I choose *Open existing vault*, **then** I pick the file with the system file picker. FevLock keeps a persistable permission so the vault is remembered after a restart, and saves to it with the content-URI strategy (TD-02 B).
12. **Given** the vault is open, **when** I open the top-bar menu (⋮) and choose **Save a copy…**, **then** the system "create file" picker opens and the encrypted vault is saved there as a `.fevlock` file with a new vault id (TD-02). This is the way to get a vault off the phone (for example to Google Drive or to the desktop app).
13. **Given** I have just created a vault, **then** a one-time banner says "This vault is stored only on this phone. Use **Save a copy** to keep a backup", with a **Save a copy** button and **Dismiss**.
14. **Given** Android backup, **then** the vault is **not** included in Google cloud backup or ADB backup, but it **is** moved to a new phone by device-to-device transfer (TD-04).
15. **Given** I press back on the list screen, **then** the app goes to the background as usual. It does not lock straight away; the 30 s background rule in US-03 applies.
16. **Given** the Android "Remove animations" setting is on, **then** reduced motion is used (US-15).

## UI notes
- The same colours, fonts, row design and animations as desktop (US-14, US-15). Only the layout changes.
- Follow Android habits: system back, bottom sheets, a floating action button.
- The detail screen uses large copy buttons, since copying is the main thing people do on a phone.
- Save errors are shown as a banner at the top of the list (US-17), because there is no bottom status bar.

## Out of scope
iOS, biometric unlock, Android autofill service, tablet layout, landscape tuning.
