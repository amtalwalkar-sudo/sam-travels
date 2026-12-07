import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { exportBrowserSnapshot, restoreBrowserSnapshot } from "../packages/storage-browser/src";
import { registerVehicleBrowserBackupParticipant } from "../apps/web/src/vehicle-backup";
import { registerDriverRecordsBrowserBackupParticipant } from "../apps/web/src/driver-records-backup";
import { registerBusinessExpensesBrowserBackupParticipant } from "../apps/web/src/business-expenses-backup";
import { HistoricalCorrectionService } from "../packages/application/src/historical-correction-service";
import { projectHistoricalCorrectionsV1 } from "../packages/domain/src/historical-correction";
import {
  assertBusinessExpenseRecordV1, assertBusinessExpenseEntryV1, assertFuelPurchaseV1,
  calculateDailyBusinessExpenses, calculateFuelIntervals, calculateFuelCostRateHistory,
} from "../packages/features/business-expenses";
import { BusinessExpensesService } from "../packages/application/src/business-expenses-service";
import { projectFuelHistoricalDailyAllocationsV1 } from "../packages/application/src/full-cost-breakeven-fuel-historical-allocation";
import { createEncryptedBackup, decryptBackupWithRecoveryKey, generateBackupRecoveryKey, parseBackupPackage, serializeBackupPackage } from "../packages/features/backup";

describe("Business Expenses browser backup participant", () => {
  let unregisterVehicle: (() => void) | undefined;
  let unregisterExpenses: (() => void) | undefined;
  let unregisterDrivers: (() => void) | undefined;
  const vehicleId = "feature:vehicle:MH01AB1234";
  const timestamp = "2026-11-14T20:00:00.000Z";

  beforeEach(async () => {
    await browserDatabase.delete();
    await browserDatabase.open();
    unregisterVehicle = registerVehicleBrowserBackupParticipant();
    unregisterExpenses = registerBusinessExpensesBrowserBackupParticipant();
    unregisterDrivers = registerDriverRecordsBrowserBackupParticipant();
  });
  afterEach(() => {
    unregisterExpenses?.(); unregisterExpenses = undefined;
    unregisterDrivers?.(); unregisterDrivers = undefined;
    unregisterVehicle?.(); unregisterVehicle = undefined;
  });

  async function seedVehicle() {
    await browserDatabase.records.put({
      id: vehicleId, schemaVersion: 1, createdAt: timestamp, updatedAt: timestamp,
      source: "web", revision: 1,
      data: {
        schemaVersion: 1, registrationNumber: "MH01AB1234", make: "Tata",
        model: "Ace", vehicleType: "LCV", fuelType: "CNG",
        yearOfManufacture: 2022, ownership: "Owned", lifecycleState: "active",
      },
    });
  }

  async function seedFuel() {
    const id = "feature:business-expenses:fuel:123e4567-e89b-42d3-a456-426614174000";
    await browserDatabase.records.put({
      id, schemaVersion: 1, createdAt: timestamp, updatedAt: timestamp,
      source: "web", revision: 1, businessDate: "2026-11-15",
      createdBy: { personId: "driver-1", role: "driver" },
      data: {
        schemaVersion: 1, kind: "fuel_purchase", id, revision: 1,
        businessDate: "2026-11-15", occurredAt: timestamp, vehicleId,
        odometerKm: 45000, pricePaisePerKg: 9000, amountPaise: 18000, partialRefill: true,
      },
    });
  }


  async function seedFuelInterval() {
    const purchases = [
      ["123e4567-e89b-42d3-a456-426614174050", "2026-11-01T09:00:00.000Z", "2026-11-01", 100, false, 50_000],
      ["123e4567-e89b-42d3-a456-426614174051", "2026-11-05T09:00:00.000Z", "2026-11-05", 110, true, 20_000],
      ["123e4567-e89b-42d3-a456-426614174052", "2026-11-10T09:00:00.000Z", "2026-11-10", 120, false, 30_000],
    ] as const;
    for (const [uuid, occurredAt, businessDate, odometerKm, partialRefill, amountPaise] of purchases) {
      const id = "feature:business-expenses:fuel:" + uuid;
      await browserDatabase.records.put({
        id, schemaVersion: 1, createdAt: timestamp, updatedAt: timestamp,
        source: "web", revision: 1, businessDate,
        createdBy: { personId: "driver-1", role: "driver" },
        data: { schemaVersion: 1, kind: "fuel_purchase", id, revision: 1, businessDate,
          occurredAt, vehicleId, odometerKm, pricePaisePerKg: 10_000, amountPaise, partialRefill },
      });
    }
  }

  it("exports and restores fuel facts under the required feature participant", async () => {
    await seedVehicle(); await seedFuel();
    const snapshot = await exportBrowserSnapshot("0.1.0");
    expect(snapshot.manifest.participants).toContainEqual({
      id: "business-expenses-records", featureId: "business-expenses",
      snapshotVersion: 1, restoreValidatorId: "business-expenses-records-v1",
    });
    expect(snapshot.data.records).toHaveLength(2);
    await browserDatabase.records.clear();
    await restoreBrowserSnapshot({ data: snapshot.data, manifest: snapshot.manifest as never, confirmed: true });
    expect(await browserDatabase.records.get(
      "feature:business-expenses:fuel:123e4567-e89b-42d3-a456-426614174000",
    )).toBeDefined();
  });

  it("restores fuel correction history and reproduces the corrected source projection", async () => {
    await seedVehicle(); await seedFuelInterval();
    const targetRecordId = "feature:business-expenses:fuel:123e4567-e89b-42d3-a456-426614174051";
    const correctionId = "backup-fuel-correction-" + crypto.randomUUID();
    const correctionService = new HistoricalCorrectionService(
      new (await import("../packages/storage-browser/src")).DexieRecordRepository(),
      { currentActor: async () => ({ role: "driver" as const, actorId: "driver-1" }) },
      {
        resolve: async record => {
          if (record.id !== targetRecordId) throw new Error("unsupported_target");
          return {
            featureId: "business-expenses",
            allowedFieldPaths: ["amountPaise"],
            validateProjectedData: assertFuelPurchaseV1,
          };
        },
      },
      "web",
      () => timestamp,
    );
    await correctionService.submit({
      correctionId, targetRecordId, expectedTargetRevision: 1, expectedChainRevision: 0,
      fieldPath: "amountPaise", afterValue: 25_000, reason: "Verified against the corrected pump receipt",
      businessEffectiveDate: "2026-11-15",
    });
    const secondCorrectionId = correctionId + "-second";
    await correctionService.submit({
      correctionId: secondCorrectionId, targetRecordId, expectedTargetRevision: 1, expectedChainRevision: 1,
      fieldPath: "amountPaise", afterValue: 27_000, reason: "Second receipt verification",
      businessEffectiveDate: "2026-11-15",
    });

    const snapshot = await exportBrowserSnapshot("0.1.0");
    expect(snapshot.data.records.some(row => (row as { id?: string }).id === "historical-correction:" + correctionId)).toBe(true);
    await browserDatabase.records.clear();
    await restoreBrowserSnapshot({ data: snapshot.data, manifest: snapshot.manifest as never, confirmed: true });

    const restoredRecords = new (await import("../packages/storage-browser/src")).DexieRecordRepository();
    const restoredCorrectionService = new HistoricalCorrectionService(
      restoredRecords,
      { currentActor: async () => ({ role: "driver" as const, actorId: "driver-1" }) },
      {
        resolve: async () => ({
          featureId: "business-expenses", allowedFieldPaths: ["amountPaise"],
          validateProjectedData: assertFuelPurchaseV1,
        }),
      },
      "web",
      () => timestamp,
    );
    const original = await restoredRecords.get(targetRecordId);
    const corrections = await restoredCorrectionService.listForTarget(targetRecordId);
    expect(original?.revision).toBe(1);
    expect((original?.data as { amountPaise: number }).amountPaise).toBe(20_000);
    expect(projectHistoricalCorrectionsV1(original!.data, corrections)).toMatchObject({
      status: "valid", data: { amountPaise: 27_000 }, chainRevision: 2,
    });
    const expenseDomain = {
      validateRecord: assertBusinessExpenseRecordV1,
      validateFuelPurchase: assertFuelPurchaseV1,
      validateExpenseEntry: assertBusinessExpenseEntryV1,
      calculateDailyExpenses: calculateDailyBusinessExpenses,
      calculateFuelIntervals,
      calculateFuelCostRateHistory,
    };
    const expenses = new BusinessExpensesService(
      restoredRecords, expenseDomain,
      { getById: async (id: string) => restoredRecords.get(id) } as never,
      () => timestamp, restoredCorrectionService,
    );
    const projectedPurchases = await expenses.listFuelPurchases();
    expect(projectedPurchases.find(row => row.id === targetRecordId)?.data.amountPaise).toBe(27_000);
    expect(await expenses.listCorrectionReferences(targetRecordId)).toEqual([
      { sourceId: "historical-correction:" + correctionId, revision: 1 },
      { sourceId: "historical-correction:" + secondCorrectionId, revision: 2 },
    ]);
    const rateHistory = await expenses.listFuelCostRateHistory();
    expect(rateHistory).toHaveLength(1);
    expect(rateHistory[0]).toMatchObject({
      completionBusinessDate: "2026-11-10", effectiveFrom: "2026-11-11",
      cumulativeSpendPaise: 57_000, cumulativeDistanceKm: 20,
      costPaisePerKm: { numerator: "57000", denominator: "20" },
      sourcePurchaseIds: [targetRecordId, "feature:business-expenses:fuel:123e4567-e89b-42d3-a456-426614174052"],
    });
  });

  it("rejects legacy Driver identity using the shared missing-reference category", async () => {
    await seedVehicle();
    await browserDatabase.records.put({
      id: "feature:driver-records:driver:driver-synthetic-001",
      schemaVersion: 1, createdAt: timestamp, updatedAt: timestamp,
      source: "web", revision: 1,
      data: { schemaVersion: 1, driverId: "driver-synthetic-001", name: "Synthetic Driver", lifecycleState: "active" },
    });
    const id = "feature:business-expenses:entry:123e4567-e89b-42d3-a456-426614174031";
    await browserDatabase.records.put({
      id, schemaVersion: 1, createdAt: timestamp, updatedAt: timestamp,
      source: "web", revision: 1, businessDate: "2026-11-15",
      data: { schemaVersion: 1, kind: "business_expense", id, revision: 1,
        sourceKind: "miscellaneous", businessDate: "2026-11-15", amountPaise: 1200,
        currencyCode: "INR", effect: "charge", vehicleId,
        driverId: "feature:driver-records:driver:missing-driver-001", category: "Parking" },
    });
    await expect(exportBrowserSnapshot("0.1.0")).rejects.toThrow("business_expense_driver_not_found");
  });

  it("rejects expense records with missing vehicle references", async () => {
    const id = "feature:business-expenses:entry:123e4567-e89b-42d3-a456-426614174010";
    await browserDatabase.records.put({
      id, schemaVersion: 1, createdAt: timestamp, updatedAt: timestamp,
      source: "web", revision: 1, businessDate: "2026-11-15",
      data: {
        schemaVersion: 1, kind: "business_expense", id, revision: 1,
        sourceKind: "traffic_challan", businessDate: "2026-11-15",
        amountPaise: 1200, currencyCode: "INR", effect: "charge",
        vehicleId, description: "Signal violation", paymentStatus: "unpaid",
      },
    });
    await expect(exportBrowserSnapshot("0.1.0")).rejects.toThrow("business_expense_vehicle_not_found");
  });

  it("recomputes historical Fuel allocation from restored encrypted Fuel and Work source facts", async () => {
    await seedVehicle();
    const date = "2026-11-02";
    const startAt = date + "T08:00:00.000Z";
    const endAt = date + "T11:00:00.000Z";
    const purchases = [
      ["fuel-open", "07:00", 100, false, 99_999],
      ["fuel-partial", "09:00", 120, true, 2_000],
      ["fuel-close", "12:00", 150, false, 3_000],
    ] as const;
    for (const [id, time, odometerKm, partialRefill, amountPaise] of purchases) {
      await browserDatabase.records.put({
        id: "feature:business-expenses:fuel:" + id,
        schemaVersion: 1, createdAt: timestamp, updatedAt: timestamp, source: "web", revision: 1,
        businessDate: date, createdBy: { personId: "driver-1", role: "driver" },
        data: { schemaVersion: 1, kind: "fuel_purchase", id: "feature:business-expenses:fuel:" + id,
          revision: 1, businessDate: date, occurredAt: date + "T" + time + ":00.000Z",
          vehicleId, odometerKm, pricePaisePerKg: 10_000, amountPaise, partialRefill },
      });
    }
    await browserDatabase.driverEvents.bulkPut([
      {
        eventId: "shift-start", committedAt: startAt, revision: 1,
        gps: { latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 8, fixAt: startAt, provider: "test" },
        command: { schemaVersion: 1, workflowVersion: 2, commandId: "shift-start", eventId: "shift-start",
          eventType: "shift_start", originSurface: "pwa", transitionAt: startAt, expectedPriorState: "idle",
          expectedRevision: 0, idempotencyKey: "shift-start",
          driverContext: { schemaVersion: 1, driverId: "driver-1", assignmentId: "assignment-1",
            vehicleId, selectionRevision: 1, driverRevision: 1, vehicleRevision: 1, assignmentRevision: 1 },
          odometer: { schemaVersion: 1, readingKm: 100 } },
      },
      {
        eventId: "shift-end", committedAt: endAt, revision: 2,
        gps: { latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 8, fixAt: endAt, provider: "test" },
        command: { schemaVersion: 1, workflowVersion: 2, commandId: "shift-end", eventId: "shift-end",
          eventType: "shift_end", originSurface: "pwa", transitionAt: endAt, expectedPriorState: "shift_active",
          expectedRevision: 1, idempotencyKey: "shift-end",
          odometer: { schemaVersion: 1, readingKm: 140, businessKm: 40 } },
      },
    ] as never[]);
    const dailyId = "work:daily-business-km:" + encodeURIComponent(vehicleId) + ":" + date;
    await browserDatabase.records.put({
      id: dailyId, schemaVersion: 1, createdAt: endAt, updatedAt: endAt,
      source: "integration", revision: 1,
      data: { schemaVersion: 1, kind: "daily_business_kilometres", sourceEventContractVersion: 1,
        vehicleId, operationalDate: date, totalBusinessKm: 40, unallocatedBusinessKm: 0,
        entries: [{ shiftId: "shift-start", shiftStartEventId: "shift-start", shiftEndEventId: "shift-end",
          shiftStartedAt: startAt, shiftEndedAt: endAt, startOdometerKm: 100, endOdometerKm: 140,
          businessKm: 40, personalKm: 0, allocationStatus: "allocated" }] },
    });

    const exported = await exportBrowserSnapshot("0.1.0");
    const { backup, recoveryKey } = await createEncryptedBackup({
      plaintext: exported.plaintext,
      manifest: exported.manifest as import("../packages/core/src/backup").SnapshotManifest,
      mode: "recovery-key-only",
      recoveryKey: generateBackupRecoveryKey(),
    });
    const parsed = parseBackupPackage(serializeBackupPackage(backup));
    const plaintext = await decryptBackupWithRecoveryKey(parsed, recoveryKey);
    const imported = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plaintext));
    await browserDatabase.records.clear();
    await browserDatabase.driverEvents.clear();
    await restoreBrowserSnapshot({
      data: imported, manifest: parsed.manifest as import("../packages/core/src/backup").SnapshotManifest,
      confirmed: true,
    });

    const restoredRows = await browserDatabase.records.toArray();
    const restoredPurchases = restoredRows.filter(row => row.id.startsWith("feature:business-expenses:fuel:"))
      .map(row => ({ id: row.id, revision: row.revision, data: row.data as any }));
    const restoredDaily = restoredRows.find(row => row.id === dailyId)!;
    const allocation = projectFuelHistoricalDailyAllocationsV1({
      purchases: restoredPurchases,
      intervals: calculateFuelIntervals(restoredPurchases.map(row => row.data)),
      dailyDistances: [{
        date, complete: true, businessKm: 40,
        entries: (restoredDaily.data as any).entries,
      }],
    }).get(date);
    expect(allocation).toMatchObject({
      businessKm: 40, fuelCostPaise: 4_000, complete: true,
      sourcePurchaseIds: [ "feature:business-expenses:fuel:fuel-close", "feature:business-expenses:fuel:fuel-partial" ],
      sourcePurchaseRevisions: [1, 1],
    });
    expect(await browserDatabase.driverEvents.toArray()).toHaveLength(2);
  });
});
