import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createBrowserDatabase, BROWSER_DATABASE_SCHEMA_VERSION, UnsupportedBrowserDatabaseVersionError } from "../packages/storage-browser/src/database";

const DATABASE_NAME = "sam-travels-browser-migration-tests";
const migrationDatabase = createBrowserDatabase(DATABASE_NAME);
const now = "2026-11-18T00:00:00.000Z";

async function createVersionOneDatabase() {
  const legacy = new Dexie(DATABASE_NAME);
  legacy.version(1).stores({
    records: "id,updatedAt,schemaVersion,deletedAt",
  });
  await legacy.open();
  await legacy.table("records").put({
    id: "vehicle:legacy-v1",
    schemaVersion: 1,
    createdAt: now,
    updatedAt: now,
    source: "web",
    revision: 4,
    data: { registrationNumber: "MH00AA0001", label: "legacy-v1" },
  });
  legacy.close();
}


async function createIntermediateDatabase(version: 2 | 3) {
  const legacy = new Dexie(DATABASE_NAME);
  const stores: Record<string, string> = {
    records: "id,updatedAt,schemaVersion,deletedAt",
    driverState: "id",
    driverIntents: "&command.eventId,status,createdAt",
    driverEvents: "&eventId,committedAt,revision",
    driverOutbox: "&id,eventId,revision,delivered,createdAt",
  };
  if (version === 3) stores.backupCheckpoints = "&id,createdAt,status";
  legacy.version(version).stores(stores);
  await legacy.open();
  await legacy.table("records").put({
    id: "intermediate:v" + version, schemaVersion: 1, createdAt: now, updatedAt: now,
    source: "web", revision: version, data: { sourceVersion: version, marker: "preserve" },
  });
  await legacy.table("driverState").put({ id: "driver-state", value: { revision: version } });
  await legacy.table("driverIntents").put({
    command: { eventId: "intent-v" + version }, status: "pending", createdAt: now,
  });
  await legacy.table("driverEvents").put({
    eventId: "event-v" + version, committedAt: now, revision: version,
  });
  await legacy.table("driverOutbox").put({
    id: "outbox-v" + version, eventId: "event-v" + version, revision: version,
    delivered: false, createdAt: now,
  });
  if (version === 3) await legacy.table("backupCheckpoints").put({
    id: "checkpoint-v3", createdAt: now, status: "checkpoint", snapshot: {},
  });
  legacy.close();
}

async function createVersionFourDatabase() {
  const legacy = new Dexie(DATABASE_NAME);
  legacy.version(4).stores({
    records: "id,updatedAt,schemaVersion,deletedAt",
    driverState: "id",
    driverIntents: "&command.eventId,status,createdAt",
    driverEvents: "&eventId,committedAt,revision",
    driverOutbox: "&id,eventId,revision,delivered,createdAt",
    backupCheckpoints: "&id,createdAt,status",
    credentialVault: "&name,updatedAt",
    credentialVaultMeta: "&id",
  });
  await legacy.open();
  await legacy.table("records").put({
    id: "finance:loan:legacy-v4",
    schemaVersion: 2,
    createdAt: now,
    updatedAt: now,
    source: "web",
    revision: 7,
    data: { principalPaise: 25000000, label: "legacy-v4" },
  });
  await legacy.table("records").put({
    id: "feature:business-settings:business", schemaVersion: 1,
    createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-02T00:00:00Z",
    source: "web", revision: 2,
    createdBy: { personId: "legacy-admin", role: "admin" },
    data: { schemaVersion: 1, businessStartDate: "2026-01-01" },
  });
  await legacy.table("records").put({
    id: "historical-correction:legacy-business-fix", schemaVersion: 1,
    createdAt: "2026-11-02T00:00:00Z", updatedAt: "2026-11-02T00:00:00Z",
    source: "web", revision: 1,
    createdBy: { personId: "legacy-admin", role: "admin" },
    data: {
      schemaVersion: 1, correctionId: "legacy-business-fix",
      targetRecordId: "feature:business-settings:business", targetRecordRevision: 2,
      featureId: "business-settings", chainRevision: 1, fieldPath: "businessStartDate",
      beforeValue: "2026-01-01", afterValue: "2026-01-02",
      reason: "Legacy audited correction",
      actor: { role: "admin", actorId: "legacy-admin" },
      recordedAt: "2026-11-02T00:00:00Z",
    },
  });
  await legacy.table("records").put({
    id: "historical-correction-chain:feature%3Abusiness-settings%3Abusiness",
    schemaVersion: 1, createdAt: "2026-11-02T00:00:00Z", updatedAt: "2026-11-02T00:00:00Z",
    source: "web", revision: 1,
    data: { schemaVersion: 1, targetRecordId: "feature:business-settings:business",
      chainRevision: 1, headCorrectionId: "legacy-business-fix" },
  });
  await legacy.table("driverState").put({ id: "driver-state", value: { revision: 12 } });
  await legacy.table("driverIntents").put({
    command: { eventId: "intent-legacy-v4" },
    status: "pending",
    createdAt: now,
  });
  await legacy.table("driverEvents").put({
    eventId: "event-legacy-v4",
    committedAt: now,
    revision: 12,
  });
  await legacy.table("driverOutbox").put({
    id: "outbox-legacy-v4",
    eventId: "event-legacy-v4",
    revision: 12,
    delivered: false,
    createdAt: now,
  });
  await legacy.table("backupCheckpoints").put({
    id: "checkpoint-legacy-v4",
    createdAt: now,
    status: "checkpoint",
    snapshot: {},
  });
  await legacy.table("credentialVault").put({
    name: "dropbox",
    nonce: "nonce",
    ciphertext: "ciphertext",
    updatedAt: now,
  });
  await legacy.table("credentialVaultMeta").put({
    id: "credential-vault",
    salt: "salt",
    checkNonce: "nonce",
    checkCiphertext: "ciphertext",
  });
  legacy.close();
}

describe("browser IndexedDB schema upgrades", () => {
  beforeEach(async () => {
    migrationDatabase.close();
    await migrationDatabase.delete();
  });

  afterEach(async () => {
    migrationDatabase.close();
    await migrationDatabase.delete();
  });

  it("upgrades a v1 records-only database to the current schema without losing records", async () => {
    await createVersionOneDatabase();

    await migrationDatabase.open();

    expect(migrationDatabase.verno).toBe(BROWSER_DATABASE_SCHEMA_VERSION);
    expect(await migrationDatabase.records.get("vehicle:legacy-v1")).toMatchObject({
      revision: 4,
      data: { registrationNumber: "MH00AA0001", label: "legacy-v1" },
    });
    expect(migrationDatabase.tables.map((table) => table.name)).toEqual(
      expect.arrayContaining([
        "records",
        "driverState",
        "driverIntents",
        "driverEvents",
        "driverOutbox",
        "backupCheckpoints",
        "credentialVault",
        "credentialVaultMeta",
        "diagnostics",
      ]),
    );

    migrationDatabase.close();
    await migrationDatabase.open();
    expect(await migrationDatabase.records.get("vehicle:legacy-v1")).toMatchObject({
      revision: 4,
      data: { label: "legacy-v1" },
    });
  });


  it("upgrades every supported intermediate source schema (v2 and v3) and preserves all existing rows", async () => {
    for (const sourceVersion of [2, 3] as const) {
      migrationDatabase.close();
      await migrationDatabase.delete();
      await createIntermediateDatabase(sourceVersion);
      await migrationDatabase.open();

      expect(migrationDatabase.verno).toBe(BROWSER_DATABASE_SCHEMA_VERSION);
      expect(await migrationDatabase.records.get("intermediate:v" + sourceVersion)).toMatchObject({
        revision: sourceVersion,
        data: { sourceVersion, marker: "preserve" },
      });
      expect(await migrationDatabase.driverState.get("driver-state")).toMatchObject({
        value: { revision: sourceVersion },
      });
      expect(await migrationDatabase.driverIntents.get("intent-v" + sourceVersion)).toMatchObject({
        status: "pending",
      });
      expect(await migrationDatabase.driverEvents.get("event-v" + sourceVersion)).toMatchObject({
        revision: sourceVersion,
      });
      expect(await migrationDatabase.driverOutbox.get("outbox-v" + sourceVersion)).toMatchObject({
        delivered: false,
        revision: sourceVersion,
      });
      if (sourceVersion === 3) {
        expect(await migrationDatabase.backupCheckpoints.get("checkpoint-v3")).toMatchObject({
          status: "checkpoint",
        });
      }
      migrationDatabase.close();
    }
  });

  it("upgrades a v4 database and preserves workflow, checkpoint and vault rows", async () => {
    await createVersionFourDatabase();

    await migrationDatabase.open();

    expect(migrationDatabase.verno).toBe(BROWSER_DATABASE_SCHEMA_VERSION);
    expect(await migrationDatabase.records.get("finance:loan:legacy-v4")).toMatchObject({
      revision: 7,
      data: { principalPaise: 25000000 },
    });
    expect(await migrationDatabase.records.get("feature:business-settings:business")).toMatchObject({
      revision: 2,
      createdBy: { personId: "legacy-admin", role: "admin" },
      data: { businessStartDate: "2026-01-01" },
    });
    expect(await migrationDatabase.records.get("historical-correction:legacy-business-fix")).toMatchObject({
      createdBy: { personId: "legacy-admin", role: "admin" },
      data: {
        correctionId: "legacy-business-fix",
        actor: { role: "admin", actorId: "legacy-admin" },
        reason: "Legacy audited correction",
      },
    });
    expect(await migrationDatabase.records.get(
      "historical-correction-chain:feature%3Abusiness-settings%3Abusiness",
    )).toMatchObject({ data: { chainRevision: 1, headCorrectionId: "legacy-business-fix" } });
    expect(await migrationDatabase.driverState.get("driver-state")).toMatchObject({
      value: { revision: 12 },
    });
    expect(await migrationDatabase.driverIntents.get("intent-legacy-v4")).toMatchObject({
      status: "pending",
    });
    expect(await migrationDatabase.driverEvents.get("event-legacy-v4")).toMatchObject({
      revision: 12,
    });
    expect(await migrationDatabase.driverOutbox.get("outbox-legacy-v4")).toMatchObject({
      delivered: false,
      revision: 12,
    });
    expect(await migrationDatabase.backupCheckpoints.get("checkpoint-legacy-v4")).toMatchObject({
      status: "checkpoint",
    });
    expect(await migrationDatabase.credentialVault.get("dropbox")).toMatchObject({
      ciphertext: "ciphertext",
    });
    expect(await migrationDatabase.credentialVaultMeta.get("credential-vault")).toMatchObject({
      salt: "salt",
    });

    migrationDatabase.close();
    await migrationDatabase.open();
    expect(await migrationDatabase.driverOutbox.get("outbox-legacy-v4")).toMatchObject({
      delivered: false,
    });
  });

  it("fails closed on a future schema version and leaves its data unchanged", async () => {
    const future = new Dexie(DATABASE_NAME);
    future.version(7).stores({
      records: "id,updatedAt,schemaVersion,deletedAt",
      futureOnly: "id",
    });
    await future.open();
    await future.table("records").put({
      id: "future:record",
      schemaVersion: 99,
      createdAt: now,
      updatedAt: now,
      source: "web",
      revision: 1,
      data: { marker: "must-survive" },
    });
    await future.table("futureOnly").put({ id: "future-row" });
    future.close();

    await expect(migrationDatabase.open()).rejects.toBeInstanceOf(UnsupportedBrowserDatabaseVersionError);

    await future.open();
    expect(await future.table("records").get("future:record")).toMatchObject({
      data: { marker: "must-survive" },
    });
    expect(await future.table("futureOnly").get("future-row")).toEqual({ id: "future-row" });
    future.close();
  });

  it("aborts a browser schema upgrade atomically and retries through the production schema", async () => {
    await createVersionFourDatabase();

    const failingUpgrade = new Dexie(DATABASE_NAME);
    failingUpgrade.version(4).stores({
      records: "id,updatedAt,schemaVersion,deletedAt",
      driverState: "id",
      driverIntents: "&command.eventId,status,createdAt",
      driverEvents: "&eventId,committedAt,revision",
      driverOutbox: "&id,eventId,revision,delivered,createdAt",
      backupCheckpoints: "&id,createdAt,status",
      credentialVault: "&name,updatedAt",
      credentialVaultMeta: "&id",
    });
    failingUpgrade.version(6).stores({
      records: "id,updatedAt,schemaVersion,deletedAt",
      driverState: "id",
      driverIntents: "&command.eventId,status,createdAt",
      driverEvents: "&eventId,committedAt,revision",
      driverOutbox: "&id,eventId,revision,delivered,createdAt",
      backupCheckpoints: "&id,createdAt,status",
      credentialVault: "&name,updatedAt",
      credentialVaultMeta: "&id",
      diagnostics: "&id,timestamp",
    }).upgrade(() => {
      throw new Error("injected_browser_upgrade_abort");
    });

    await expect(failingUpgrade.open()).rejects.toThrow("injected_browser_upgrade_abort");
    failingUpgrade.close();

    const inspection = new Dexie(DATABASE_NAME);
    inspection.version(4).stores({
      records: "id,updatedAt,schemaVersion,deletedAt",
      driverState: "id",
      driverIntents: "&command.eventId,status,createdAt",
      driverEvents: "&eventId,committedAt,revision",
      driverOutbox: "&id,eventId,revision,delivered,createdAt",
      backupCheckpoints: "&id,createdAt,status",
      credentialVault: "&name,updatedAt",
      credentialVaultMeta: "&id",
    });
    await inspection.open();
    expect(inspection.verno).toBe(4);
    expect(await inspection.table("records").get("finance:loan:legacy-v4")).toMatchObject({
      revision: 7,
      data: { principalPaise: 25000000, label: "legacy-v4" },
    });
    expect(await inspection.table("credentialVault").get("dropbox")).toMatchObject({
      ciphertext: "ciphertext",
    });
    inspection.close();

    await migrationDatabase.open();
    expect(migrationDatabase.verno).toBe(BROWSER_DATABASE_SCHEMA_VERSION);
    expect(await migrationDatabase.records.get("finance:loan:legacy-v4")).toMatchObject({
      revision: 7,
      data: { principalPaise: 25000000, label: "legacy-v4" },
    });
    expect(migrationDatabase.tables.map(table => table.name)).toContain("diagnostics");
  });

});
