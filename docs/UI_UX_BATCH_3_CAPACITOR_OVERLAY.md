# UI/UX Batch 3 — Capacitor Overlay Parity

Status: implementation complete; branch `uiux/batch-3-capacitor-overlay`. Exact final CI evidence is maintained in PR #123. Physical-device keyboard/focus/inset acceptance remains outstanding.
Base: Batch 2 head `3c73c142668196066cd6377807f4ca522a6f2542`.
PR #121 and PR #122 remain draft/unmerged; `main` remains untouched.

## Frozen overlay boundaries

- Shift start/end remain PWA-controlled. The native overlay does not expose an Online/Offline shift toggle.
- The overlay remains visible only after committed shift start and is dismissed only after committed shift end.
- Cancel Ride remains available only in Going to Pickup, before Start Ride, per the existing native overlay contract.
- Trip actions use the shared versioned action contract and the existing native command pipeline.
- Fare, Toll, Parking, and Cancellation Fee continue to use existing Room-backed working copies and submission paths.
- Fuel is PWA-owned. The overlay shortcut opens Sam Travels; the driver then uses the persistent PWA Fuel entry control. It does not create a native Fuel form, second store, or alternate submission path. Fuel remains available in the PWA while the overlay is hidden or disabled.

## Native window and keyboard safeguards

- Preserve the single `TYPE_APPLICATION_OVERLAY` window and existing touch/drag/minimize/bubble behavior.
- Keep `FLAG_NOT_FOCUSABLE` while no editable form is visible.
- When a supported form is visible, clear `FLAG_NOT_FOCUSABLE` and `FLAG_ALT_FOCUSABLE_IM`, preserve other native window flags, and request `SOFT_INPUT_ADJUST_RESIZE`.
- Resize the native ScrollView to the visible display bounds when the IME changes the available area. Do not copy the PWA CSS viewport/keyboard strategy into the overlay.
- No Kotlin/Java Capacitor bridge signatures, Room schemas, workflow services, or domain/application rules are changed.

## Acceptance evidence to collect

1. The accessible trip-action button dispatches the same action callback and shared command as the swipe.
2. Window focus policy toggles only the expected focus flags and requests resize.
3. Existing Fare/Toll/Parking and Cancellation Fee validation, save, minimize/restore, and service-recreation tests remain passing.
4. Fuel shortcut opens Sam Travels, where the persistent PWA-owned Fuel entry control remains available; no native fuel submission path is created.
5. Overlay bounds remain usable with the keyboard open and on short displays; no extra overlay window or touch/focus regression.
6. Full six required CI gates pass on the exact final head.
7. Physical-device keyboard/focus/inset acceptance is reported separately from emulator/CI results.

No merge or promotion is authorized by this batch.
