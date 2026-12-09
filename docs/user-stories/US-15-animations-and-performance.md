# US-15 — Animations and performance

**Priority:** Must

## User story
As a **user**, I want **snappy, smooth animations**,
so that **the app feels fast and alive and never sluggish**.

**Principle:** motion confirms an action; it never delays one.

## Timing rules
- Durations of **120–250 ms**. Nothing longer than 300 ms, except toasts that stay on screen.
- **Ease-out** for things that appear, **ease-in** for things that leave. No linear motion.
- Animate only transform and opacity where possible (cheap for the GPU).

## Required animations
| Where | Animation |
|-------|-----------|
| Unlock / lock | Unlock card fades and scales out, the main view fades in (≤ 300 ms) |
| Details panel | Slides in from the right and out again |
| List row | Hover background fades in about 100 ms. The selection highlight glides to the new row |
| Sidebar | The active-item highlight glides between items |
| Add entry | New row expands into place with a short highlight |
| Delete entry | Row collapses and the rows below slide up |
| Favorite | Heart "pops" (scale up, then back) while it fills in |
| Copy | Copy icon turns into a checkmark |
| Toast | Slides up from the bottom. A progress bar shows the time left |
| Wrong password | Field shakes from side to side |
| Search | Rows that drop out fade away. The list does not jump |
| Details ↔ edit | Cross-fade with no change in size |

## Acceptance criteria
1. **Given** a vault with 1,000 entries, **then** all animations run at **60 fps** (and up to 120 fps on high-refresh displays where the framework allows).
2. **Given** an animation is playing, **when** I click or type, **then** my input is handled at once. The animation is interrupted and heads to its new target; it never blocks input.
3. **Given** I do anything, **then** I see visual feedback within **100 ms**.
4. **Given** the OS "reduce motion" setting is on (Windows "Animation effects", macOS "Reduce motion", Android "Remove animations"), **then** movement is replaced by simple fades or removed. (This follows the OS setting; the app adds no setting of its own.)
5. **Given** the app starts, **then** the unlock screen appears within **1 s** on desktop and within **2 s** on Android (cold start).
6. **Given** the key is being derived during unlock (US-02), **then** the UI stays responsive because the work runs off the UI thread.

## Out of scope
Custom animation speeds, decorative or idle animations.
