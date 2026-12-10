import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import {
  BACKUP_SNAPSHOT_SCHEMA_VERSION,
  RECORD_ENVELOPE_SCHEMA_VERSION,
} from "../packages/core/src/persistence-contract";
import { BROWSER_DATABASE_SCHEMA_VERSION } from "../packages/storage-browser/src/database";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { exportBrowserSnapshot } from "../packages/storage-browser/src/backup-snapshot";
import { registerBrowserBackupParticipants } from "../apps/web/src/register-browser-backup-participants";
import { registerBackupParticipants, registerFeatures } from "../packages/core/src/features";
import { BUSINESS_SETTINGS_FEATURE } from "../packages/features/business-settings";
import { DRIVER_RECORDS_FEATURE } from "../packages/features/driver-records";
import { COMPLIANCE_FEATURE } from "../packages/features/compliance";
import { MAINTENANCE_FEATURE } from "../packages/features/maintenance";
import { BUSINESS_EXPENSES_FEATURE } from "../packages/features/business-expenses";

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

    // Derive the expected manifest from the feature-owned persistence contracts,
    // including the custom feature definitions registered by the browser adapters.
    const features = registerFeatures([
      BUSINESS_SETTINGS_FEATURE,
      DRIVER_RECORDS_FEATURE,
      COMPLIANCE_FEATURE,
      MAINTENANCE_FEATURE,
      BUSINESS_EXPENSES_FEATURE,
    ]);
    const registered = [...registerBackupParticipants(features).values()]
      .sort((left, right) => left.id.localeCompare(right.id));
    const manifestContracts = [...(manifest.participants ?? [])]
      .sort((left, right) => left.id.localeCompare(right.id));
    expect(manifestContracts).toEqual(registered.map(contract => ({
      id: contract.id,
      featureId: contract.featureId,
      snapshotVersion: contract.snapshotVersion,
      restoreValidatorId: contract.restoreValidatorId,
    })));

    // The feature catalogue validates each migration chain on registration;
    // retain a deterministic schema/migration inventory alongside backup owners.
    const migrationInventory = [...features.values()]
      .filter(feature => feature.persistence)
      .map(feature => ({
        featureId: feature.id,
        schemaVersion: feature.persistence!.schemaVersion,
        migrations: feature.persistence!.migrations.map(migration => ({
          id: migration.id,
          fromVersion: migration.fromVersion,
          toVersion: migration.toVersion,
        })),
        participantId: feature.persistence!.backup.participantId,
        snapshotVersion: feature.persistence!.backup.snapshotVersion,
        restoreValidatorId: feature.persistence!.restore.validatorId,
      }))
      .sort((left, right) => left.featureId.localeCompare(right.featureId));
    expect(migrationInventory).toHaveLength(11);
    for (const feature of migrationInventory) {
      expect(feature.migrations).toHaveLength(feature.schemaVersion - 1);
      expect(feature.migrations.every((migration, index) =>
        migration.fromVersion === index + 1 && migration.toVersion === index + 2
      )).toBe(true);
    }
  });
  it("cross-checks shared record and snapshot versions against browser and Room schema owners", () => {
    const roomSource = readFileSync(new URL(
      "../android/app/src/main/java/in/samtravels/app/LocalDatabase.kt",
      import.meta.url,
    ), "utf8");
    const nativeEnvelopeSource = readFileSync(new URL(
      "../android/app/src/main/java/in/samtravels/app/RecordEnvelopeContract.kt",
      import.meta.url,
    ), "utf8");
    const roomSchemaV2 = JSON.parse(readFileSync(new URL(
      "../android/app/schemas/in.samtravels.app.LocalDatabase/2.json",
      import.meta.url,
    ), "utf8")) as { database?: { version?: number } };
    const roomSchemaV3 = JSON.parse(readFileSync(new URL(
      "../android/app/schemas/in.samtravels.app.LocalDatabase/3.json",
      import.meta.url,
    ), "utf8")) as { database?: { version?: number } };

    expect(RECORD_ENVELOPE_SCHEMA_VERSION).toBe(1);
    expect(nativeEnvelopeSource).toMatch(/CURRENT_SCHEMA_VERSION\s*=\s*1/);
    expect(BACKUP_SNAPSHOT_SCHEMA_VERSION).toBe(1);
    expect(BROWSER_DATABASE_SCHEMA_VERSION).toBe(6);
    expect(browserDatabase.verno).toBe(BROWSER_DATABASE_SCHEMA_VERSION);
    expect(roomSource).toMatch(/LOCAL_DATABASE_SCHEMA_VERSION\s*=\s*3/);
    expect(roomSource).toContain("object : Migration(1, 2)");
    expect(roomSource).toContain("object : Migration(2, 3)");
    expect(roomSchemaV2.database?.version).toBe(2);
    expect(roomSchemaV3.database?.version).toBe(3);
    expect(roomSource).not.toMatch(/fallbackToDestructiveMigration/);
  });

  it("cross-checks every persistent feature's record-schema owner and central migration implementation", () => {
    const schemaOwners = [
      { featureId: "platform", participantId: "platform-records", restoreValidatorId: "platform-records-v1", path: "../packages/core/src/persistence-contract.ts", symbols: ["assertRecordEnvelope"] },
      { featureId: "work", participantId: "work-driver-state", restoreValidatorId: "work-driver-state-v1", path: "../packages/features/work/domain/driver-workflow.ts", symbols: ["assertDriverStateContract", "assertDriverIntentContract", "assertDriverEventContract", "assertDriverOutboxContract"] },
      { featureId: "logbook", participantId: "logbook-events", restoreValidatorId: "logbook-events-v1", path: "../packages/features/work/domain/driver-workflow.ts", symbols: ["assertDriverEventContract"] },
      { featureId: "finance", participantId: "finance-records", restoreValidatorId: "finance-records-v1", path: "../packages/features/finance/index.ts", symbols: ["assertFinanceLoanRecordV1", "assertFinanceLoanPrepaymentStateV1"] },
      { featureId: "vehicle", participantId: "vehicle-records", restoreValidatorId: "vehicle-records-v1", path: "../packages/features/vehicle/index.ts", symbols: ["assertVehicleRecordV1"] },
      { featureId: "performance", participantId: "performance-records", restoreValidatorId: "performance-records-v1", path: "../packages/features/performance/index.ts", symbols: ["assertPerformanceRecordV1"] },
      { featureId: "business-settings", participantId: "business-settings-records", restoreValidatorId: "business-settings-records-v1", path: "../packages/features/business-settings/index.ts", symbols: ["assertBusinessSettingsRecordV1"] },
      { featureId: "business-expenses", participantId: "business-expenses-records", restoreValidatorId: "business-expenses-records-v1", path: "../packages/features/business-expenses/index.ts", symbols: ["assertBusinessExpenseRecordV1"] },
      { featureId: "driver-records", participantId: "driver-records", restoreValidatorId: "driver-records-v1", path: "../packages/features/driver-records/index.ts", symbols: ["assertDriverRecordV1", "assertDriverAssignmentHistoryV1"] },
      { featureId: "compliance", participantId: "compliance-records", restoreValidatorId: "compliance-records-v1", path: "../packages/features/compliance/index.ts", symbols: ["assertComplianceRecordV1", "assertComplianceOverlapReviewV1"] },
      { featureId: "maintenance", participantId: "maintenance-records", restoreValidatorId: "maintenance-records-v1", path: "../packages/features/maintenance/index.ts", symbols: ["assertMaintenanceRecordV1"] },
    ] as const;
    const features = registerFeatures([
      BUSINESS_SETTINGS_FEATURE, DRIVER_RECORDS_FEATURE, COMPLIANCE_FEATURE,
      MAINTENANCE_FEATURE, BUSINESS_EXPENSES_FEATURE,
    ]);
    const migrationInventory = [...features.values()]
      .filter(feature => feature.persistence)
      .map(feature => ({
        featureId: feature.id,
        schemaVersion: feature.persistence!.schemaVersion,
        migrations: feature.persistence!.migrations,
        participantId: feature.persistence!.backup.participantId,
        snapshotVersion: feature.persistence!.backup.snapshotVersion,
        restoreValidatorId: feature.persistence!.restore.validatorId,
      }));
    const featureIds = migrationInventory.map(feature => feature.featureId).sort();
    expect(featureIds).toEqual(schemaOwners.map(owner => owner.featureId).sort());

    const persistedInventory = JSON.parse(readFileSync(new URL(
      "../docs/PHASE_4B_PERSISTENCE_OWNERSHIP_INVENTORY.json",
      import.meta.url,
    ), "utf8"));
    expect(persistedInventory.artifactVersion).toBe(1);
    expect(persistedInventory.recordEnvelope).toEqual({
      schemaVersion: RECORD_ENVELOPE_SCHEMA_VERSION,
      owner: "packages/core/src/persistence-contract.ts",
      validators: ["assertRecordEnvelope"],
      nativeOwner: "android/app/src/main/java/in/samtravels/app/RecordEnvelopeContract.kt",
      nativeValidator: "RecordEnvelopeContract.validate",
    });
    expect(persistedInventory.backupSnapshot).toEqual({
      schemaVersion: BACKUP_SNAPSHOT_SCHEMA_VERSION,
      owner: "packages/core/src/persistence-contract.ts",
    });
    expect(persistedInventory.browserDatabase).toEqual({
      currentVersion: BROWSER_DATABASE_SCHEMA_VERSION,
      declaredUpgradeVersions: [1, 2, 3, 4, 6],
      owner: "packages/storage-browser/src/database.ts",
    });
    expect(persistedInventory.roomDatabase).toEqual({
      currentVersion: 3,
      migrations: [{ from: 1, to: 2 }, { from: 2, to: 3 }],
      schemaSnapshots: [2, 3],
      owner: "android/app/src/main/java/in/samtravels/app/LocalDatabase.kt",
    });
    expect(persistedInventory.features).toEqual([...schemaOwners].sort((left, right) => left.featureId.localeCompare(right.featureId)).map(owner => {
      const feature = migrationInventory.find(candidate => candidate.featureId === owner.featureId)!;
      const path = owner.path.replace(/^\.\.\//, "");
      return {
        featureId: feature.featureId,
        schemaVersion: feature.schemaVersion,
        migrations: feature.migrations,
        participantId: feature.participantId,
        snapshotVersion: feature.snapshotVersion,
        restoreValidatorId: feature.restoreValidatorId,
        recordSchemaOwner: { path, validators: [...owner.symbols] },
      };
    }));
    for (const owner of schemaOwners) {
      const feature = migrationInventory.find(candidate => candidate.featureId === owner.featureId);
      expect(feature, owner.featureId + " must have a registered persistence contract").toBeTruthy();
      expect(feature!.participantId).toBe(owner.participantId);
      expect(feature!.restoreValidatorId).toBe(owner.restoreValidatorId);
      expect(feature!.schemaVersion).toBe(1);
      expect(feature!.migrations).toHaveLength(0);
      const source = readFileSync(new URL(owner.path, import.meta.url), "utf8");
      for (const symbol of owner.symbols) {
        expect(source, owner.featureId + " schema owner must export " + symbol).toContain(symbol);
      }
    }

    // Feature-level records are currently schema v1 (no feature-owned record
    // migrations). Physical database migrations are centralized in these two
    // storage owners and must stay ordered and non-destructive.
    expect(migrationInventory.every(feature => feature.schemaVersion === 1 && feature.migrations.length === 0)).toBe(true);
    const browserSource = readFileSync(new URL("../packages/storage-browser/src/database.ts", import.meta.url), "utf8");
    expect(browserSource).toContain("BROWSER_DATABASE_SCHEMA_VERSION = 6");
    const declaredBrowserVersions = [
      ...[...browserSource.matchAll(/this\.version\((\d+)\)\.stores\(/g)].map(match => Number(match[1])),
      BROWSER_DATABASE_SCHEMA_VERSION,
    ].sort((left, right) => left - right);
    expect(declaredBrowserVersions).toEqual(persistedInventory.browserDatabase.declaredUpgradeVersions);
    expect(browserSource).toContain("this.version(BROWSER_DATABASE_SCHEMA_VERSION).stores(");
    const roomSource = readFileSync(new URL("../android/app/src/main/java/in/samtravels/app/LocalDatabase.kt", import.meta.url), "utf8");
    expect(roomSource).toContain("LOCAL_DATABASE_SCHEMA_VERSION = 3");
    const roomMigrationEdges = [...roomSource.matchAll(/object : Migration\((\d+),\s*(\d+)\)/g)]
      .map(match => ({ from: Number(match[1]), to: Number(match[2]) }));
    expect(roomMigrationEdges).toEqual(persistedInventory.roomDatabase.migrations);
    expect(roomSource).not.toMatch(/fallbackToDestructiveMigration/);
  });

});
