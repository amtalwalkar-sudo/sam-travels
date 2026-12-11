# Single-Car / Single-Driver Business Ownership and Attribution Contract

**Status:** User-approved product and business-rule amendment, 2026-12-04. This contract supersedes earlier multi-vehicle, multi-driver and Admin-person assumptions wherever they conflict.
**Scope:** Business ownership, record relationships, attribution, authorization, corrections, bootstrap, persistence, backup/restore and cross-platform behaviour.
**Product rule:** One business, one operating car, one driver. There is no Admin person, Admin account or Admin role. This does not remove the **Admin** navigation destination or its presentation workspace; Admin is a screen/workspace label, not a person, identity, role or authorization requirement.

## 1. Authoritative ownership model

The app has three ownership destinations:
1. **The car** — vehicle identity and every record that describes, legally applies to, costs, services, finances or measures that car.
2. **The driver** — driver profile and information that describes that driver, plus operational events that the driver actually performs.
3. **Business-wide / unassigned** — records and settings that belong to the business as a whole and do not describe the car or driver. These must not be assigned to a person merely because an earlier implementation called that person Admin.

Every record must have an explicit ownership classification. Unassigned means intentionally not linked to a person or vehicle; it does not mean missing, invalid, orphaned, or awaiting an Admin to claim it.

## 2. Car-owned records

The single active car is the automatic vehicle context. No vehicle picker or manual assignment is required during normal work.

Car-owned records include vehicle profile and registration/ownership details; Compliance applying to the car (insurance, permit, tax, fitness, PUC and renewals); vehicle Loan and its EMI, payments, prepayments and settlement history; Maintenance visits, general maintenance expenses, odometer readings and per-kilometre rate history; Fuel purchases and fuel/mileage intervals; car-related expenses, cost allocation and vehicle-level calculations; and trips and shift snapshots' vehicle relationship.

Persist the stable vehicleId on every car-owned record or immutable operational snapshot. Do not infer ownership from whichever car happens to be selected in the UI at read time. Preserve historical vehicle IDs on old records.

## 3. Driver-owned records

The single active driver is the automatic driver context. No driver picker, person enrolment, role activation, or driver-to-person linking is required for normal operation.

Driver-owned records include driver profile and licence/contact details; driver-specific identity and profile information; shifts and trips' driver relationship; and driver-originated operational facts and driver-specific evidence.

Persist the stable driverId on driver-owned records and operational snapshots. Do not use a separate personId/Admin identity as a prerequisite for the driver to work.

## 4. Business-wide records remain unassigned

Business-wide records include business start date and business settings; Platform Fees; business-level traffic challan policy/configuration; miscellaneous business expense policy and performance targets/settings; business-level calculation policies and configuration; and records whose ownership is not intrinsically the car or driver.

Where a record is intrinsically car-related (for example a traffic challan for the operating car), it belongs to the car, not to the person who entered it. Where an expense or setting is genuinely business-wide, its owner is business/unassigned.

createdBy, actorId, personId, and UI access-role fields must not be repurposed as ownership. Source, timestamp, device and correction provenance may be retained without creating a person relationship. A record may have an audit provenance event while its business owner remains unassigned.

## 5. No Admin identity or Admin authorization role

- Do not create, import, seed, promote, activate, select, or recover an Admin person.
- Do not create a synthetic person whose purpose is to satisfy an Admin check.
- Do not require an Admin PIN, Admin profile, Admin role, Admin enrolment, person link, or role activation to start a shift or use business-wide workflows.
- Remove Admin-person setup and person/role selection from the product experience.
- Do not silently convert existing Admin people into drivers or attach their records to the driver.
- Legacy Admin identity and attribution records are historical migration inputs only. They must not be treated as current business ownership or required for current operation.

The current single-user local installation is the access boundary. Application commands still validate domain invariants, record revisions, correction reasons, source ownership, and transaction/recovery rules. Removing the Admin role must not remove those safeguards.

## 6. Attribution and corrections

Ownership and authorship are separate concepts. A car-owned record stays car-owned even when a driver records it. A business-wide record stays unassigned even when a user enters it.

For a driver-originated operational event, driver attribution may be retained as driverId. For a business-wide record or correction that previously required Admin attribution, do not substitute the driver or a synthetic Admin. Represent the actor as explicitly unassigned/business-originated, retaining timestamp, source, device and reason where required.

Historical corrections remain append-only, reasoned, revision-checked and idempotent. They must preserve the original record and correction chain. Authorization is based on the single-installation business boundary and target-record policy, not on possession of an Admin role. Driver self-only restrictions apply only where the business rule specifically requires them; they must not be accidentally imposed on business-wide corrections.

New and migrated correction schemas must distinguish an intentionally unassigned actor from corrupt or absent required data. Existing historical Admin actor IDs remain immutable audit history and are not rewritten to Driver IDs.

## 7. Bootstrap and operating configuration

- Setup consists of entering the car details and driver details once.
- When exactly one active car and one active driver exist, Work uses them automatically.
- No separate person profile is required to connect the driver to Work.
- Do not create a Driver–Vehicle assignment workflow solely to make a single fixed car/driver pair selectable. If the existing assignment record remains as a compatibility relationship, it is established automatically and is not a user-facing prerequisite or person identity.
- If the car or driver is not yet entered, only the workflow that genuinely needs that missing entity may be unavailable. Business-wide setup and optional settings must not block shift start.
- If duplicate active cars or drivers are encountered in legacy data, do not guess or silently reassign history. Surface a specific recoverable data-integrity issue; the product remains designed for one car and one driver, not fleet management.

## 8. Migration and compatibility

- Preserve all existing record IDs, revisions, timestamps, vehicle IDs, driver IDs, financial values, correction chains and backup history.
- Do not bulk-reassign legacy Admin-owned records to the driver or car.
- Classify each existing record by its actual domain relationship: car, driver, or business/unassigned.
- Retain legacy Admin person/link records only as historical compatibility data until a validated migration can safely retire them. They must not be read as a current Admin identity or block the app.
- Migrations must be repeatable, idempotent, transactional where supported, backup-compatible and tested on both IndexedDB and Room.
- New writes use the new ownership and attribution semantics. Reads must safely support historical schema versions without fabricating ownership.

## 9. Acceptance tests

- Fresh install can enter one car and one driver and start Work without an Admin/person setup.
- Existing install with legacy Admin profile can recover and operate without activating or selecting Admin.
- No new Admin person, Admin role, or Admin link is created during bootstrap.
- Car-owned records consistently reference the configured vehicleId.
- Driver-owned records consistently reference the configured driverId.
- Business-wide records have no person/driver owner and remain so through edits, calculations, backup and restore.
- Corrections to business-wide records do not invent an Admin or attach the driver; original records and append-only correction history remain intact.
- Work remains available when optional business-wide settings are absent; calculations expose incomplete status for missing required financial inputs rather than fabricated zero.
- Browser/IndexedDB and Android/Room produce equivalent ownership, attribution and correction results.
- Legacy Admin history is preserved and never silently rewritten.

## 10. Implementation order

1. Make this contract and the business ownership matrix authoritative.
2. Remove Admin identity creation, Admin role assumptions and Admin identity UI from the composition root.
3. Establish automatic single-car and single-driver context directly from their domain records.
4. Update correction/authoring contracts to support intentionally unassigned business attribution without weakening validation.
5. Update each feature's ownership links and commands according to Sections 2–4.
6. Update migrations, backup/restore validation, browser and Android parity tests.
7. Remove obsolete Admin-oriented tests and replace them with acceptance tests in Section 9; do not simply delete authorization or integrity assertions.
8. Run full CI and report any remaining device/account acceptance separately.
