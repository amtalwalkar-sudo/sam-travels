# Form Architecture and Behaviour Contract

Status: approved form rules and recommendations documented; runtime implementation and acceptance are separate work.
Scope: the shared form foundation for all current and future Sam Travels workflows across the PWA and native Android presentation surfaces.
Authority: this contract defines form architecture and common behaviour. It supplements the shared-foundation, feature-module, persistence, transaction/recovery, security/compatibility, and UI/UX contracts. It does not replace feature-owned business rules.

## 1. Governing principles

- Every form uses one shared underlying form architecture. Forms may have different layouts, field arrangements, sections, and presentation according to their purpose.
- The shared form framework owns reusable mechanics: field rendering primitives, form state handling, validation capabilities, action confirmation, operation feedback, interruption recovery integration, and accessibility/input conventions.
- Each form owns its business meaning and declares its applicable fields, validation rules, requiredness, date/time behaviour, primary action, lifecycle stages, and post-action edit/delete policy.
- Forms collect and present information. They must not create feature-local persistence, recovery, transaction, synchronization, or business-rule systems.
- Domain/application services remain authoritative for business rules, calculations, validation that affects business acceptance, persistence, and state transitions. UI validation is helpful feedback, not a replacement for authoritative validation.
- Shared components and contracts must be extensible. Adding a form or changing its presentation must not break existing forms, saved data, business logic, or integrations.
- All persistent form data participates in the shared persistence, migration, backup/restore, recovery, diagnostics, and architecture-enforcement foundations as applicable.

## 2. Form definition and configuration

Each form must declare, through a versioned form definition or equivalent contract:
- Stable form identifier and definition/schema version.
- Owning feature and the business purpose of the form.
- Fields, field types, labels, and any help text.
- Which fields are required and which are optional.
- Applicable validation rules and whether a rule warns or blocks.
- Whether date and/or time fields are present, their defaults, and permitted ranges.
- Exactly one primary completion action: **Save** or **Submit**.
- Applicable lifecycle stages and valid transitions.
- Whether drafts/in-progress work can be edited, and the post-submission editing policy.
- Whether manual deletion is allowed, and its safeguards.
- Layout/presentation configuration without embedding business rules in the UI.

A form must not inherit arbitrary business constraints merely because another form uses the same field type or component.

## 3. Shared form architecture and flexible presentation

- Current and future forms use the same underlying form framework and shared contracts.
- Form layouts are purpose-specific. They may use reusable sections, collapsible groups, different field arrangements, and concise or expanded layouts.
- Long forms should be navigable and should not force unnecessary scrolling or expose every optional section at once.
- Presentation is decoupled from form state, business rules, validation policy, and persistence.
- The same form definition and business behaviour must be usable from supported PWA and native Android surfaces. Surface-specific presentation may differ where appropriate, but must not change business meaning or validation.
- Layouts and controls must adapt to supported phone sizes and orientations without losing entered values.

## 4. Lifecycle and status visibility

The shared lifecycle vocabulary is:
- **New:** the form has been opened and no explicit Save/Submit operation has completed.
- **In progress:** the driver has entered information; the working copy is retained but has not been explicitly saved or submitted.
- **Saved / Created:** an explicit Save action created the record successfully.
- **Submitted / Created:** an explicit Submit action created the record successfully.
- **Edited:** an explicit Edit action updated an existing record successfully.
- **Deleted:** an explicit Delete action deleted a record successfully, where permitted.
- **Finalized:** the form's business process reached its defined final state.

A form uses only the stages relevant to its purpose. Not every form must implement every stage. A form definition must specify valid transitions and the meaning of completion.

- The UI must clearly distinguish in-progress working copies, saved/created records, submitted/created records, edited records, deleted records, finalized, pending, and failed states where applicable.
- Retaining an in-progress working copy is not the same as an explicit Save, Submit, Edit, or Delete business-record action.
- Closing a screen, navigating away, or reopening the app must never by itself imply that a form was submitted or finalized.
- A success state must only be shown after the authoritative operation has durably succeeded.

## 5. One primary action: Save or Submit

- Each form has exactly one primary completion action: **Save** or **Submit**, selected according to that form's business purpose.
- A form must not present Save and Submit together as competing actions.
- **Save** and **Submit** are both explicit record-creation actions. The form definition determines which primary action label applies to that workflow; neither label means draft-only.
- **Edit** updates an existing record, subject to the owning feature's correction, revision and audit rules.
- **Delete** deletes a record only where the owning feature's deletion policy permits it; protected historical records remain protected.
- In-progress preservation and draft save/resume are separate working-copy operations. They do not create or update authoritative business records and must not be confused with the explicit Save or Submit actions.
- The selected action, its meaning, and resulting lifecycle state must be clear before the driver confirms it.
- Each action requires one clear confirmation. Do not stack duplicate confirmation prompts for the same operation.
- After a successful operation, show a clear confirmation such as **✅ Saved successfully** or **✅ Submitted successfully**, matching the action.
- Never show success before the authoritative durable commit is confirmed.
- If an operation fails or remains pending, show the truthful state and retain the entered information for retry/recovery. Do not imply success.

## 6. In-progress preservation, drafts, and editing

- In-progress preservation is automatic; the driver is not required to press a separate draft-save button. As fields change, the working copy is retained without interrupting data entry.
- If the driver leaves a partially completed form without pressing Save or Submit—including navigating to another page, switching to another app, backgrounding or closing the app—the entered information must remain available when that same form is reopened. The driver must not have to re-enter it.
- In-progress preservation is a recovery/working-copy capability, not an implicit Save or Submit action. It must not show a Saved/Submitted-success message or create/update an authoritative business record.
- The form must restore the correct working copy for the correct form instance/business record. It must not mix values between different forms, records, or drivers.
- Retained working copies must survive supported interruptions, including navigation, switching apps, app backgrounding, process termination, app closure, phone restart and recovery, subject to platform persistence guarantees and the shared persistence/recovery contract. Phone-restart recovery must be tested on supported surfaces; if a platform limitation prevents it, document that limitation rather than implying support. Never silently discard entered information.
- An explicit Save creates a business record; it does not create a draft. A later change to that record uses the explicit Edit action.
- A form's definition must distinguish the retained in-progress working copy from a business record created by Save or Submit.
- If a form can be opened from more than one surface, both surfaces must resolve to the same authoritative form instance and revision.

## 7. Created, edited and finalized record policy

- Save and Submit create authoritative business records. The form definition declares the appropriate primary action and the record's subsequent lifecycle.
- Existing records are changed through the explicit Edit action, subject to the owning feature's revision, correction and audit rules. Edit must not silently overwrite immutable history.
- Delete removes a record only where the owning feature's deletion policy permits it; protected historical/financial records remain protected.
- Where a record can be corrected, preserve the required original values and auditable correction history.
- Corrections must follow the owning feature's historical-correction, transaction, and recovery rules.
- Finalization conditions are form-specific. A form must not become finalized merely because it was submitted unless its declared business process defines those states as equivalent.

## 8. Required fields and validation

- Requiredness is form-specific. Some forms have mandatory fields; others may have no mandatory fields.
- Each form clearly marks required fields where applicable and explains missing or invalid information at the point it can be corrected.
- The shared architecture provides reusable validation capabilities for common field types, including dates, times, numbers, amounts, text, phone numbers, and selections.
- Each form chooses which capabilities and rules apply to each field, including permitted ranges, precision, formatting, and whether a violation warns or blocks.
- Business-specific validation remains owned by the relevant domain/application feature. Shared field validation must not impose the same rules on every form.
- A warning is appropriate for unusual but potentially legitimate values. A blocking error is reserved for values that violate an actual form/business invariant.
- Validation messages must identify the field and explain what needs correction. Do not erase or silently rewrite a value when validation fails.
- User-facing forms use concise, human-readable field labels and help text; do not expose internal field keys, schema names, UUIDs, command IDs, raw error codes, API messages or implementation comments.
- Each input explains what information is requested and, where relevant, its expected format, units, required/optional status and date meaning. Distinguish a business/effective date from the date an entry was created or recorded; do not leave that distinction implicit when it affects eligibility or calculations.
- Validation and submission feedback use plain language, identify the field or action that needs attention, explain the reason that matters to the user and state the correction or next step where possible. Do not hide a material business reason or replace it with a vague generic error.
- Technical identifiers, source revisions, correction-chain details and raw diagnostics remain in authoritative records and appropriate audit/developer views; they are not routine form content. A user-useful business reference may be displayed with a clear label when needed to identify a record.

- Authoritative validation must be repeated at the business/application boundary when the form action is executed; client-side checks alone are not sufficient.

## 9. Date and time behaviour

- A form may have a date field, a time field, both, or neither.
- Date/time presence, defaults, permitted ranges, timezone interpretation, and historical-date policy are defined by the individual form and its business rules.
- The shared framework provides consistent date/time input capabilities but must not impose a universal default date or universal date restriction.
- Persist actual instants and required local/timezone context according to the shared time contract. Do not alter historical event times to fit a display date or operational period.

## 10. Field input, fat-finger protection, and illogical-entry safeguards

- Use an appropriate keyboard and input mode for each field type, including numeric/decimal keyboards where suitable.
- Apply sensible field-length limits based on the field's declared business meaning.
- Format values clearly for entry and review without changing their stored meaning.
- Detect likely accidental entries where practical, such as an extra zero, implausible odometer progression, or an amount far outside an explicitly defined contextual range.
- For unusual but potentially valid values, show a clear warning, identify the value, and let the driver review and confirm or correct it.
- Block only values that violate a defined business invariant or permitted range. Do not reject a value solely because it is unusual.
- Never silently remove digits, change units, round, clamp, or otherwise rewrite a driver's entry. Any normalization must be an explicit, documented field rule and must be visible to the driver.
- Do not use one global "normal amount" or historical average as an unquestionable limit. Contextual anomaly detection may inform a warning, but must not silently decide that a legitimate entry is invalid.
- Where a form's risk warrants it, show a concise review of important values before its one Submit action. Avoid unnecessary review screens for low-risk forms.
- Prevent accidental double taps and duplicate action execution through the shared idempotent command/action boundary, not merely by disabling a button visually.

## 11. Units, currency, and numeric precision

- Every numeric field must make its meaning and unit clear where ambiguity is possible (for example ₹, km, litres, minutes, quantity, or percentage).
- Currency fields use the currency defined by the owning feature; initial Sam Travels monetary records use INR as defined by the driver workflow contract.
- Each field declares permitted decimal precision, rounding policy, and storage representation. Display formatting must not change the stored value.
- Do not mix values with different units or silently convert them. Any conversion must be explicit, correct, and visible.
- Calculated/read-only values should be distinguishable from driver-entered values. Where a calculation materially affects a business decision, provide a concise explanation of its inputs or calculation basis.

## 12. Keyboard, touch, and accessibility behaviour

- Controls must have clear labels and be usable on mobile touchscreens, with adequate touch targets and spacing to reduce accidental taps.
- Focus order should follow the form's logical reading and entry order.
- The keyboard's Done/Next action must not accidentally trigger Save, Submit, deletion, or another business operation.
- Use the appropriate keyboard for the expected data and preserve entered values when the keyboard opens/closes or focus changes.
- Important state and error information must not rely on colour alone. Use text, icons, or other clear cues as well.
- Support readable text, clear contrast, and assistive-technology labels within the shared UI/UX contract.

## 13. Editing, deletion, and destructive-action safeguards

- Editing and manual deletion are form-specific capabilities. Each form explicitly declares whether they are permitted and under what conditions.
- Drafts/in-progress working copies may be edited according to their form policy. Existing records are changed only through the explicit Edit action and the owning feature's correction/audit rules; Delete follows the declared deletion policy.
- Every destructive or potentially damaging action must explain what will be affected and its consequences before execution.
- Require explicit confirmation for destructive actions. The confirmation must identify the target/impact clearly and must not be a vague generic prompt.
- Protect against accidental repeated deletion or destructive execution. Report success only after the operation succeeds.
- Preserve audit history, recovery checkpoints, and restore safeguards wherever required by the data's business significance and the shared contracts.
- Do not offer deletion where the owning feature requires an immutable/auditable correction or reversal instead.

## 14. Interruption, duplicate, and consistency safeguards

- A form operation must be safe across slow responses, offline conditions, repeated taps, navigation, app backgrounding, process death, WebView recreation, and restart.
- Use stable operation identity/idempotency so retrying the same intended Save/Submit does not create duplicate records or duplicate business effects.
- A pending operation must be distinguishable from a failed operation and from a committed operation.
- If the form's authoritative record changes while an older form instance is open, do not silently overwrite the newer revision. Detect the conflict and use the owning feature's reconciliation policy.
- Failure to update diagnostics, UI animation, or a presentation surface must not undo or misreport an already committed business operation.
- Form state and operation status must reconcile from authoritative persisted state after recovery; screen memory is never the source of truth.

## 15. Versioning, migration, backup, and compatibility

- Form definitions and persisted form data must be versioned where their shape or meaning is persisted.
- Changes to fields, units, validation semantics, lifecycle transitions, or calculations must be reviewed for compatibility and require explicit migrations where stored data interpretation changes.
- Existing in-progress working copies, drafts, submitted records, and finalized records must remain readable and recoverable across supported app upgrades.
- Form-owned persistent data participates in the shared feature registration and complete backup/restore participant model. No form may create a private backup path or bypass shared restore validation/checkpoint/rollback.
- Unknown or unsupported form/data versions must produce a safe, visible needs-attention outcome; never silently discard or reinterpret stored values.

## 16. Shared foundation and enforcement

- Every form inherits the mandatory shared foundation: authoritative persistence, atomic transactions, idempotency, lifecycle recovery, offline policy, versioning/migration, backup/restore, bounded privacy-safe diagnostics, and architecture enforcement.
- Installed Android PWA/WebView and native overlay surfaces use the same Room-backed application/repository boundary. Browser-only PWA uses the corresponding IndexedDB adapter under the same domain/application contract.
- Form-specific behaviour is implemented through feature-owned definitions and business services, not parallel form frameworks or feature-local persistence/recovery systems.
- Architecture and conformance checks must prevent new forms from bypassing the shared form and application boundaries.

## 17. Conformance and scope guard

A form conforms only when:
- It uses the shared form architecture and declares its form-specific policies.
- It exposes only its single declared primary completion action.
- Its lifecycle and status indicators accurately reflect authoritative operation outcomes.
- In-progress data is retained without being misrepresented as an explicit Save or Submit.
- Its required fields, validation, date/time rules, units, precision, and edit/delete policies match its approved business rules.
- It prevents duplicate effects and preserves data through supported interruption/recovery paths.
- Its destructive actions and unusual-value warnings follow this contract.
- Its data remains compatible with shared migration, backup/restore, and audit requirements.
- Units, currency, precision, rounding, keyboard, touch, and accessibility requirements in Sections 11–12 are approved shared requirements.
- Viewport adaptation, keyboard-safe visibility, sequential field navigation, automatic focus policy, forgiving correction, and submission-protection requirements in Section 18 are satisfied.
- Native Android overlay panel, stable positioning, thumb-zone ergonomics, hand preference, keyboard adaptation, and PWA/native form parity requirements in Section 20 are satisfied.

This contract records approved architecture and product rules only. It does not claim these guarantees are already implemented or runtime-enforced. Runtime changes, schema changes, UI changes, and implementation acceptance require a separate explicit authorization and test plan.


## 18. Viewport, keyboard-aware presentation, focus, and forgiving data entry

### Viewport and scrolling
- Use a fit-first, scroll-when-needed approach. Short forms should fit within the usable viewport where practical; longer forms may scroll vertically.
- Do not force a non-scrolling layout when it would make fields or controls cramped. Avoid unnecessary nested scrolling and unnecessary scrolling in short forms.
- Layouts must adapt to different supported phone sizes, orientations, and changing keyboard heights. Avoid fixed dimensions that cause content to be clipped.
- When the keyboard opens, adapt or reposition the form so the active field, its label, entered value, and relevant help/validation message remain visible.
- No field, error message, or essential action may be obscured behind the keyboard. The primary Save/Submit action must remain logically reachable without overlapping or hiding form content.
- Save or Submit placement is form-specific and must appear where it is most logical for that workflow. It is not required to be universally fixed at the bottom or universally placed after the last field.

### Keyboard and keypad selection
- Select the input method appropriate to each field: numeric, decimal numeric, text, phone, date/time, or another suitable type.
- Numeric entry must use the appropriate whole-number or decimal input mode according to the field's declared precision.
- Do not apply surprising automatic formatting while the driver is typing. Make backspace, clearing, selecting, and replacing digits straightforward.
- A shared custom numeric keypad may be used if native/system keyboards cannot reliably provide the required visibility, consistency, or driver-friendly behaviour. Any custom keypad must support the field's required digits, decimal separator where permitted, backspace, clear, and an explicit Next/Done action. It must preserve the same validation and business semantics across PWA and Android overlay surfaces.
- A custom keypad is an implementation option, not a reason to create a separate form framework or input/business-rule path.

### Automatic focus and keyboard opening
- Automatic focus on the first logical editable field is the default for straightforward data-entry forms. Where appropriate, open the suitable keyboard automatically so the driver can begin entering information without first tapping the field.
- This is especially important for short, task-oriented forms such as Fare and Cancellation Fee entry: when the form opens, focus the amount field and present the appropriate numeric keypad, allowing direct entry followed by the form's explicit Submit action.
- Apply the same direct-entry principle to other forms wherever the next action is unambiguous and immediate data entry is expected.
- Do not automatically open the keyboard when the driver must first read instructions, choose a section, make a prerequisite selection, or when no suitable first field is yet available. In those cases, focus/open the keyboard only after the necessary choice or context is established.
- Automatic focus must never interrupt an active task, obscure essential context, or move focus unexpectedly.

### Sequential field navigation
- Each form declares its logical data-entry order independently of visual layout.
- For multi-field forms, the keyboard's Next/Enter action moves focus to the next eligible editable field in that declared order, without requiring the driver to tap each field.
- Keep the keyboard open when moving between compatible fields. When the next field requires a different input type, switch to the appropriate input method without losing entered values.
- Skip hidden, collapsed, inapplicable, calculated, and read-only fields. Optional fields are included or skipped according to the form's declared entry flow; do not unexpectedly force entry into an unopened optional section.
- The driver may tap any visible editable field to revisit and correct an earlier value. Sequential navigation must not remove manual navigation or correction freedom.
- The final field's Done action dismisses the keyboard or moves to an appropriate review state. It must never trigger Save, Submit, deletion, or another business operation implicitly.
- Enter/Next navigation must work consistently across PWA and Android overlay forms, within the capabilities of each platform's input method.

### Forgiving correction and validation recovery
- Preserve all valid entries when a field fails validation. Never clear the entire form because one field is incorrect.
- Keep the driver at the relevant field or return focus to it in a predictable way; identify the issue and explain how to correct it.
- Tapping an actionable validation message may focus or scroll to the relevant field. Validation must not cause unrelated or repeated unexpected cursor jumps.
- Do not lose the driver's position or entered values when the keyboard opens/closes, focus changes, or validation is displayed.
- Make field values easy to edit, replace, and correct before submission. Never silently alter the driver's entered value.
- Distinguish editable, calculated, read-only, required, and optional fields visually and accessibly. Use clear grouping and collapsible secondary sections where they reduce cognitive load without hiding required information.
- For longer forms, provide a clear sense of progress or section position where useful, without adding unnecessary steps to short forms.

### Submission and interaction safeguards
- Keyboard Next/Enter/Done actions are navigation controls, not implicit business actions. Only the form's explicitly labelled Save or Submit control performs its declared completion action.
- Prevent accidental double submission through the shared idempotent command boundary and show a truthful pending state while saving.
- Do not clear the form or advance the workflow until durable save/submit success is confirmed. On failure, retain entries and make correction or retry straightforward.
- Use adequate touch targets, spacing, readable labels, and logical focus order. Important errors and status must remain understandable without relying on colour alone.

## 19. Repeated-entry workflows and safe batch completion

These requirements apply to every form that supports entering multiple records or items in one working session. They are not limited to Admin or any particular feature.

### Form-declared completion pattern
- The shared form architecture supports both **save each entry** and **submit the whole batch** patterns. Each form declares which pattern applies according to its business purpose; the framework must not force one pattern on every workflow.
- **Save each entry:** each completed entry is durably saved as its own record before the user proceeds to the next entry. The user can then choose to add another entry or finish the session. A later entry failure must not undo earlier successfully saved records.
- **Submit the whole batch:** entries are collected in a batch and submitted together through one explicit batch completion action. The batch and its individual entries must have clear retained draft/pending/failed/committed states as applicable. The system must not represent an incomplete or pending batch as submitted.
- The form definition must make the chosen pattern and the meaning of its primary action clear. The shared one-primary-action rule remains in force; repeated-entry controls such as **Add another** are navigation/workflow controls, not competing Save/Submit actions.

### Fast, accurate repeated entry
- Repeated-entry forms should minimize unnecessary typing, taps, and navigation while preserving clear review and correction.
- Provide an explicit **Add another** flow where multiple entries are valid. Reuse prior values only when the field is stable and reuse is appropriate; never carry forward values that are likely to differ between records without clear review.
- Show a concise summary of entries already added and provide a straightforward way to inspect, edit, or remove an entry before the relevant completion boundary, subject to the owning feature's audit and deletion policy.
- Preserve the logical field order, automatic-focus, suitable-keyboard, Enter/Next, forgiving-validation, and viewport rules in Section 18 for each repeated entry. Moving to another entry must not unexpectedly reset unrelated form context or lose entered values.
- Prevent duplicate entries and duplicate batch effects through stable record/operation identity and the shared idempotent command boundary. A repeated tap or retry must not create an unintended second record.

### Interruption, recovery, and truthful status
- Preserve both the current in-progress entry and all previously completed entries in the session across navigation, backgrounding, process termination, restart, and supported recovery.
- On resume, clearly distinguish entries already durably saved from entries that remain in progress, drafts, pending submission, or failed. Never imply that a batch or entry was committed when it was not.
- For save-each-entry workflows, a failure while saving the current entry must retain that entry for retry without duplicating earlier saved entries.
- For whole-batch workflows, retain the complete batch and its entry-level data after validation or submission failure; allow correction/retry according to the owning feature's rules. Batch submission must be atomic where the business operation requires all-or-nothing semantics; otherwise the form definition must declare the permitted partial-success behaviour and report it precisely.
- Do not clear, discard, or advance past uncommitted entries until the authoritative durable outcome is known. Recovery must reconcile from persisted state, not screen memory.

### Driver safety
- Fast-entry design must never encourage or require the driver to operate the phone while the vehicle is moving. Entry, review, correction, and batch completion must be safely pausable and resumable when the vehicle is stopped.
- Where a workflow is interrupted by driving or another safety-critical activity, preserve its state and allow the driver to resume later without losing completed or in-progress entries.
- Any automatic capture or background operation must follow its separately approved event, permission, privacy, and shared-foundation contracts; repeated-entry convenience must not introduce continuous tracking or unapproved automatic business actions.



## 20. Native Android overlay form presentation, positioning, and thumb reachability

These requirements apply when a shared form is presented in the native Android overlay above another application. They define a presentation mode for the existing shared form architecture; they do not create a separate form framework, business-rule path, persistence path, or recovery system.

### Window and panel composition
- The native overlay uses a full-screen transparent overlay window as its positioning surface. The form itself is a distinct, opaque panel within that window; the form is not merely a swipe bar or transparent text floating over the underlying application.
- The opaque panel presents the actual form, with the same approved field arrangement, labels, control meanings, validation, and primary-action semantics as the corresponding PWA form, adapted responsively to the available Android viewport.
- The overlay panel does not include the Sam Travels PWA header or bottom navigation. Android system UI, including status/navigation/gesture areas and the input method, remains governed by the operating system and must be respected.
- The panel must remain visually legible over arbitrary underlying applications and light, dark, busy, or changing backgrounds. Use a sufficiently opaque, high-contrast panel surface; do not depend on the underlying app's colours or content for readability.
- Where Android permits, touches outside the panel must continue to reach the underlying application. The transparent positioning surface must not unnecessarily intercept the entire screen or create unintended touch blocking. Touches within the panel belong to the form.

### Movable panel and predictable position
- The opaque panel is movable vertically within safe screen bounds. A dedicated, visually identifiable drag handle is the primary repositioning control; dragging fields, amount values, choices, or the primary action must not move the panel.
- On first use, place the panel near the bottom of the usable screen, above the system gesture/navigation area, to support comfortable one-handed reach.
- Remember the driver's preferred panel position and restore it when the overlay or another supported form opens again. Moving the panel must not alter form values, focus state, business state, or operation identity.
- The preferred position is independent of which underlying application is currently visible. Switching between supported host applications must not cause arbitrary panel jumps.
- Keep the panel's internal geometry stable when it moves: width, field order, relative spacing, amount-field placement, selection placement, and primary Save/Submit placement should remain consistent. The panel moves as a unit; its controls must not independently rearrange just because the panel was dragged.
- Constrain the panel to the usable viewport. If screen dimensions, orientation, display cut-outs, system insets, or other safe-area boundaries change, preserve the preferred position as closely as possible while keeping the complete form and its primary action accessible. Any necessary responsive adjustment must be deterministic, not a jump to an unrelated location.
- The saved position may be represented relative to the usable viewport so it can be restored sensibly across supported size changes. Do not hard-code coordinates for one handset or screen resolution.

### Thumb-zone ergonomics and hand preference
- Apply one-handed thumb-reachability principles. Place frequent entry and completion controls in comfortable lower-screen reach zones, with the primary action consistently located and easy to reach.
- Keep amount entry, common Driver-paid/Customer-paid choices, and the primary Save/Submit action reachable without unnecessary stretching. Use adequately sized, well-spaced touch targets and avoid placing frequent actions in difficult-to-reach upper corners.
- Support a right-hand or left-hand preference. Hand preference may adjust the panel's horizontal alignment or relevant control alignment while preserving the same form meaning, logical field order, and predictable primary-action location.
- Keep the drag handle separate from data-entry and completion controls so repositioning cannot be confused with editing or submitting.
- Thumb-zone layout is an ergonomic aid for use when safely stopped. It must not encourage or require phone interaction while the vehicle is moving.

### Keyboard, viewport, and form-state continuity
- When the Android keyboard or custom keypad opens, adapt the usable viewport and keep the active field, entered value, relevant validation/help, and primary action accessible. Preserve the panel's preferred anchor and geometry as much as the reduced viewport permits.
- If the full panel cannot fit above the keyboard, use a predictable minimal repositioning or internal scrolling strategy. Do not obscure the active field or primary action, overlap controls, or unexpectedly relocate the panel to an unrelated screen position.
- Keyboard opening/closing, field focus changes, validation, orientation changes, and panel dragging must not clear or alter entered values, change the form instance/revision, or trigger Save/Submit.
- Preserve the same logical field order, automatic-focus policy, numeric keypad behaviour, Next/Done semantics, validation messages, and forgiving correction rules as the PWA, subject to platform input-method differences.
- The primary action must remain in a consistent relative location within the panel wherever the available viewport allows. Any unavoidable adjustment caused by keyboard or system insets must be predictable and must not cause accidental activation.

### PWA/native parity and Android constraints
- The native panel should match the PWA form's visual design as closely as practical, including field arrangement, spacing, labels, control styling, and primary-action placement. Platform-specific components are permitted only where needed for Android compatibility and must not change the workflow or business meaning.
- Fare and Cancellation Fee forms use the same shared form definitions and authoritative application/business services on PWA and native overlay. Fare retains its required Fare amount and optional Toll/Parking amounts with independent Driver-paid/Customer-paid selections; Cancellation Fee retains its approved amount rules. The overlay must not introduce separate calculations, validation, or persistence.
- Overlay positioning, touch dispatch, keyboard/IME behaviour, system bars, permissions, and background-window restrictions vary by Android version and device/OEM. The implementation must adapt to supported platform capabilities, report or handle unavailable behaviour safely, and never promise that application content can cover or override protected system UI.
- If the overlay is interrupted, recreated, or reattached, restore the same authoritative form instance and its entered values through the shared persistence/recovery boundary. Reconstruct the preferred panel position independently from business/form state.

### Acceptance requirements
- Verify first-use bottom placement, vertical drag using only the handle, safe-boundary clamping, saved-position restoration, and stable placement across different underlying applications.
- Verify that dragging does not change field values, focus, form revision, pending operation, or submission state; tapping form controls does not drag the panel.
- Verify right-hand and left-hand preferences, thumb reachability, target sizing, and consistent primary-action location.
- Verify keyboard show/hide, numeric/custom keypad, validation, focus navigation, orientation/viewport changes, display insets, and small-screen behaviour without clipping or losing data.
- Verify outside-panel touch pass-through where supported and ensure the overlay does not unnecessarily block the underlying app.
- Verify PWA/native parity for Fare and Cancellation Fee fields, field order, validation, calculations, save outcomes, and recovery.
- Verify overlay/WebView/process recreation and restart restore both the authoritative form state and the preferred panel position without duplicate Save/Submit effects.
- Record platform/device limitations separately; automated tests or emulator results do not by themselves establish physical-device acceptance.

## 21. Automated architecture enforcement and form conformance

These requirements turn the form contract into machine-checkable safeguards. Documentation and code review remain useful, but neither is sufficient to establish conformance. The applicable checks must run automatically in CI and must be required release checks, not advisory jobs.

### Machine-checkable form definitions
- Every implemented form must be discoverable through the shared form registry or equivalent authoritative registration mechanism. A registration declares a stable form ID, definition version, owning feature, field definitions, requiredness, validation policy, date/time and numeric semantics where applicable, exactly one primary action, lifecycle transitions, edit/delete policy, and supported presentation surfaces.
- Definitions must be validated against a versioned schema. Missing, duplicate, malformed, or unsupported registrations must fail validation; do not silently substitute defaults for business-critical policy.
- The registry is a source of discoverability and conformance metadata, not a second source of business truth. Domain/application services remain authoritative for business rules, calculations, validation, persistence, and state transitions.
- Form presentation configuration must not contain business calculations, persistence operations, or feature-owned transaction/recovery logic.

### Static architecture enforcement
- CI architecture checks must inspect both TypeScript and Kotlin/Android source boundaries, including imports, dependency direction, public feature entry points, and direct access to platform or persistence implementations.
- Checks must reject form-specific persistence/recovery stores, direct database access from presentation code, duplicated business calculations or validation paths, bypasses of the shared application command boundary, and unauthorized cross-feature imports.
- Checks must detect prohibited patterns across production source, not merely a selected set of TypeScript files. Kotlin/Android checks are mandatory wherever native form or overlay code participates.
- Suppressions or exceptions must be narrow, justified, owned, and reviewable. Broad exclusions, blanket allowlists, or disabling a failing rule to make CI green are not acceptable.

### Automated behavioural conformance
- Shared contract tests must validate every registered form definition and its declared lifecycle/action policy.
- Form tests must cover required/optional fields, warning-versus-blocking validation, units/precision/rounding, date/time rules, Save-versus-Submit semantics, lifecycle transitions, edit/delete policy, and authoritative business-boundary validation as applicable to that form.
- Persistence and recovery tests must cover in-progress retention, durable Save/Submit outcomes, idempotent retries, duplicate taps/delivery, stale revisions, interruption, process recreation, restart, migration, and restore participation.
- Surface-parity tests must execute equivalent operations through PWA and native Android presentation and verify identical business validation, calculations, command outcomes, and authoritative record revisions.
- Overlay conformance tests must additionally cover panel positioning, drag isolation, keyboard/IME adaptation, safe insets, touch pass-through where supported, state continuity, and responsive behaviour. Emulator/CI evidence must remain distinct from physical-device/OEM acceptance.
- Tests must include negative fixtures that intentionally violate a rule and prove the corresponding check fails. A suite that only proves valid examples pass is insufficient to demonstrate enforcement.

### CI and release-gate behaviour
- Architecture, registry/schema validation, form conformance, persistence/recovery, and supported surface-parity suites must be required CI checks for changes that can affect forms or their shared foundations. Changes to shared foundations must trigger the full relevant suite.
- A detectable architecture bypass, invalid form definition, failed conformance test, or regression in an existing form blocks the check and release. Do not weaken existing checks or mark a failed/skipped suite as passing.
- CI output should identify the violating form/rule/test and provide actionable diagnostics without exposing driver data, GPS coordinates, secrets, or financial payloads.
- Record which checks ran and their results. A green CI run proves only the automated scenarios exercised; it does not prove physical-device ergonomics, OEM-specific overlay behaviour, or any deferred external acceptance.
- New forms are not considered conformant merely because they compile, render, or pass generic smoke tests. They must pass the shared definition, architecture, behavioural, persistence/recovery, and applicable PWA/native conformance gates.

### Acceptance requirements
- Demonstrate a valid registered form passes schema and conformance checks.
- Demonstrate negative fixtures fail for missing/duplicate IDs, missing primary action, both Save and Submit, undeclared fields/policies, presentation-layer business logic, direct persistence access, prohibited TypeScript/Kotlin dependencies, and application-boundary bypasses.
- Demonstrate each registered form is included in the conformance suite without maintaining a second manually curated form list.
- Demonstrate regression tests catch a changed business result or validation rule that causes PWA/native divergence.
- Demonstrate interruption, duplicate delivery, migration, and restore failures block the relevant required CI checks.
- Demonstrate diagnostic output is actionable and privacy-safe, and that physical-device acceptance is tracked separately from CI.

This section defines the target enforcement contract. It does not claim that a complete form registry, all static rules, or all runtime conformance tests already exist. Implementation and evidence belong to the separately authorized runtime-enforcement phase; documentation alone is not acceptance.
