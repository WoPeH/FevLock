# US-14 — Look and layout (desktop)

**Priority:** Must

## User story
As a **user**, I want a **plain, modern and uncluttered interface**,
so that **the app is pleasant to use and I find things without thinking**.

## Layout (based on the reference)

```
┌──────────────┬───────────────────────────────────┬────────────────────┐
│ FevLock      │  🔍 Search                         │  Entry details      │
│              │ ───────────────────────────────── │  (closable panel)   │
│ ▸ All entries│  [G] GitHub        github.com  ♥ 3d│                    │
│ ▸ Favorites  │      dev@mail.com                  │  Username   [copy] │
│ ──────────── │  [N] Netflix       netflix.com  ♡ 1w│  Password   [copy] │
│ + New group  │      me@mail.com                   │  ...               │
│ ≡ General    │  ...                               │                    │
│ ≡ Work       │                                    │                    │
│ ≡ Banking    │                                    │                    │
│              │                                    │                    │
│ + New entry  │                                    │                    │
│ 🔒 Lock      │                                    │                    │
├──────────────┴───────────────────────────────────┴────────────────────┤
│ Personal.fevlock · 124 entries                              ✓ Saved   │
└────────────────────────────────────────────────────────────────────────┘
```

- **Sidebar** (about 220 px): app name, *All entries*, *Favorites*, a divider, groups, and *+ New entry* / **Lock** at the bottom. This is the only Lock button.
- **Centre:** search field and entry list (US-04).
- **Right panel** (about 320 px): entry details or form (US-06, US-07). It can be closed, like the Queue panel in the reference.
- **Bottom bar** (thin, information only): vault name, entry count and the save state (*Saving… / ✓ Saved / ⚠ Not saved*, see US-17).

## Visual rules
- **Dark theme only** in the MVP, with near-black backgrounds in three levels: app background, panels, and raised/hover.
- **One accent colour**, used sparingly: selection, primary button, focus ring. A separate **warning colour** is used only for errors such as "Not saved".
- **Text:** a bright primary colour for titles and a muted grey for secondary lines, as in the reference.
- **Font:** one sans-serif font (bundled, for example Inter), base size 13–14 px. Monospace only for passwords.
- **Shapes:** 6–8 px rounded corners on rows, buttons, inputs and panels.
- **Icons:** one outlined, single-colour icon set.
- Separate things with **space, not borders**. Thin dividers only between sidebar sections.

## Acceptance criteria
1. **Given** the window is at least 1,100 px wide, **then** sidebar, list and right panel are all visible side by side.
2. **Given** the window is narrower than 1,100 px, **then** the right panel slides **over** the list instead of squeezing it.
3. **Given** any window size, **then** the window cannot be made smaller than **800 × 500 px**.
4. **Given** any screen, **then** text contrast meets **WCAG AA** (4.5:1 for normal text).
5. **Given** I use the keyboard, **then** every interactive element can be reached with Tab and shows a visible focus ring.
6. **Given** I am on desktop, **then** every clickable element has a hover state.
7. **Given** I compare any two screens, **then** they use the same spacing scale (for example 4 / 8 / 12 / 16 / 24 px) and the same colour tokens. Colours and sizes are not hard-coded per screen.
8. **Given** any screen, **then** the keyboard shortcuts in TD-03 work as listed, and webview defaults do not appear: no find bar, new window, print dialog, reload, zoom or browser context menu.

## Out of scope
Light theme, custom accent colour, compact mode.
