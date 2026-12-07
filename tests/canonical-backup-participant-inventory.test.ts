import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { exportBrowserSnapshot } from "../packages/storage-browser/src/backup-snapshot";
import { registerBrowserBackupParticipants } from "../apps/web/src/register-browser-backup-participants";

const expectedOwners = {
  "business-settings-records": ["business-settings", "business-settings-records-v1"],
  "vehicle-records": ["vehicle", "vehicle-records-v1"],
  "driver-records": ["driver-records", "driver-records-v1"],
  "compliance-records": ["compliance", "compliance-records-v1"],
  "maintenance-records": ["maintenance", "maintenance-records-v1"],
  "finance-records": ["finance", "finance-records-v1"],
  "business-expenses-records": ["business-expenses", "business-expenses-records-v1"],
  "performance-records": ["performance", "performance-records-v1"],
  "platform-records": ["platform", "platform-records-v1"],
  "work-driver-state": ["work", "work-driver-state-v1"],
  "logbook-events": ["logbook", "logbook-events-v1"],
} as const;

describe("Phase 4B canonical browser backup participant inventory", () => {
  let unregister: (() => void) | undefined;

  beforeEach(async () => {
    unregister = registerBrowserBackupParticipants();
    await browserDatabase.close();
    await browserDatabase.delete();
    await browserDatabase.open();
  });

  afterEach(async () => {
    unregister?.();
    unregister = undefined;
    await browserDatabase.close();
    await browserDatabase.delete();
  });

  it("exports the exact owner-to-feature-to-restore-validator contract shared with Room", async () => {
    const { manifest } = await exportBrowserSnapshot("phase4b-inventory-test");
    const actual = Object.fromEntries((manifest.participants ?? []).map(participant => [
      participant.id,
      [participant.featureId, participant.restoreValidatorId],
    ]));
    expect(actual).toEqual(expectedOwners);
    expect(Object.keys(actual)).toHaveLength(11);
    expect(new Set(Object.keys(actual)).size).toBe(11);
    expect(new Set(Object.values(actual).map(([, validator]) => validator)).size).toBe(11);
  });
});
