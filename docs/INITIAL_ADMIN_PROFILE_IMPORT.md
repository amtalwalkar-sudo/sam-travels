# Historical initial Admin profile import

**Status:** Retired from automatic application bootstrap on 2026-12-04.

The versioned profile file and its idempotent import helper are retained as historical implementation/test material. The application composition root no longer invokes `seedInitialAdminProfile`. A fresh installation therefore does not create a prefilled Vehicle, Driver, Compliance or Loan record.

The current first-run setup is owner-entered:

1. Enter the single Admin name.
2. Enter the Vehicle details.
3. Enter the Driver details.

The app then links the same person to the Driver profile, adds the Driver role, creates the single active Driver–Vehicle assignment, and selects that Driver for Work. No manual role activation, person linking, vehicle assignment or Work-driver selection is required.

This retirement affects only automatic creation on a fresh installation. It does not delete, rewrite, or replace records already stored on an upgraded installation. Existing profile records and history remain authoritative. A future import or migration must be explicitly authorized and must preserve stable IDs, revisions, attribution and backup/restore guarantees.
