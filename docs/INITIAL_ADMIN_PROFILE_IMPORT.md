# Historical initial Admin profile import

**Status:** Retired. This document is retained only to explain legacy data and must not be used as current setup instructions.

The former initial profile workflow created or requested an Admin identity and then linked it to Driver and Vehicle setup. That model is superseded by [Single-Car / Single-Driver Business Ownership and Attribution Contract](SINGLE_CAR_SINGLE_DRIVER_OWNERSHIP_CONTRACT.md), approved 2026-12-04.

## Current product rule

- Enter the single car details once. Car-related records belong to that car.
- Enter the single driver details once. Driver-related records and driving activity belong to that driver.
- There is no Admin person, Admin account, Admin role, or separate Admin setup.
- Business-wide records and settings that previously appeared under Admin remain business-wide/unassigned. Do not attach them to the driver or invent an Admin identity.
- Work uses the one active car and one active driver automatically. No manual driver selection, person link, role activation, or fleet assignment workflow is required.

## Legacy installation handling

Existing Admin profiles, person links, and historical records are preserved as legacy data until a tested migration can retire them. They must not be activated, promoted, or treated as the current operator. Existing record ownership must be determined from the actual domain relationship: car, driver, or business/unassigned. Never rewrite historical Admin actor IDs to the driver ID and never move a business-wide record onto the driver.

Any future migration must preserve stable IDs, revisions, timestamps, financial values, correction history, and backup/restore compatibility. See the ownership contract for required migration and cross-platform acceptance tests.
