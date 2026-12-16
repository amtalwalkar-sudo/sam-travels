import { describe, expect, it, vi } from "vitest";
import { PerformanceCalculationServiceV1, type PerformanceCalculationReadModelsV1 } from "../packages/application/src/performance-calculation-service";
import { PerformanceTripRevenueAdapterV1 } from "../packages/application/src/performance-trip-revenue-adapter";
import type { CompletedTripFinancialObligation } from "../packages/application/src/trip-financial-service";
import type { RecordEnvelope } from "../packages/core/src/types";
import type { AtomicRecordRepository } from "../packages/core/src/repositories";
import { PerformanceAdminSettingsServiceV1 } from "../packages/application/src/performance-admin-settings-service";
import { PerformanceCalculationSnapshotBoundaryV1 } from "../packages/application/src/performance-calculation-snapshot-boundary";
class MemoryRepository implements AtomicRecordRepository {
  private rows = new Map<string, RecordEnvelope<unknown>>();
  async get<T>(id: string) { return this.rows.get(id) as RecordEnvelope<T> | undefined; }
  async put<T>(record: RecordEnvelope<T>) { this.rows.set(record.id, record as RecordEnvelope<unknown>); }
  async list<T>() { return [...this.rows.values()] as Array<RecordEnvelope<T>>; }
  async remove(id: string) { this.rows.delete(id); }
  async compareAndSet<T>(id: string, expectedRevision: number | null, next: RecordEnvelope<T>) {
    const current = this.rows.get(id);
    if (expectedRevision === null ? current !== undefined : current?.revision !== expectedRevision) return false;
    this.rows.set(id, next as RecordEnvelope<unknown>);
    return true;
  }
}
function sources(): PerformanceCalculationReadModelsV1 {
  return {
    businessSettings: { getBusinessStartDate: vi.fn(async () => "2026-03-15") },
    driverTarget: { getMonthlyTargetPaise: vi.fn(async () => 50_000) },
    revenue: { listVerifiedDailyRevenue: vi.fn(async () => [
      { date: "2026-03-16", grossFarePaise: 10_000, cancellationFeePaise: 500, verified: true,
        sourceRefs: [{ sourceId: "fare", revision: 1 }, { sourceId: "cancel", revision: 1 }] },
    ]) },
    operatingCosts: { listDailyCosts: vi.fn(async () => [
      { date: "2026-03-16", kind: "fuel" as const, amountPaise: 1_000, verified: true,
        sourceRefs: [{ sourceId: "fuel", revision: 1 }] },
    ]) },
    emi: {
      listDailyEmiAllocations: vi.fn(async () => [
        { date: "2026-03-16", kind: "emi" as const, amountPaise: 2_000, verified: true,
          sourceRefs: [{ sourceId: "emi", revision: 1 }] },
      ]),
    },
    compliance: {
      listDailyComplianceAllocations: vi.fn(async () => [
        { date: "2026-03-16", kind: "compliance" as const, amountPaise: 500, verified: true,
          sourceRefs: [{ sourceId: "compliance", revision: 1 }] },
      ]),
    },
    manualPreBusinessCosts: { listDailyManualRecovery: vi.fn(async () => [
      { date: "2026-03-16", amountPaise: 3_000, sourceId: "manual-pre", revision: 1,
        origin: "manual" as const, note: "Initial setup",
        sourceRefs: [{ sourceId: "manual-pre", revision: 1 }] },
    ]) },
    completeness: { getCompleteness: vi.fn(async () => [{ source: "all", status: "complete" as const }]) },
  };
}
describe("PerformanceCalculationServiceV1", () => {
  it("retains independent verified costs when Revenue read is unavailable", async () => {
    const readModels = sources();
    readModels.revenue.listVerifiedDailyRevenue = vi.fn(async () => {
      throw new Error("trip_financial_store_unavailable");
    });
    const result = await new PerformanceCalculationServiceV1(readModels)
      .calculate("2026-03-16", "2026-03-16");
    expect(result.sourceReadiness.revenue.status).toBe("unavailable");
    expect(result.sourceReadiness.revenue).not.toHaveProperty("value");
    expect(result.sourceReadiness.fuel).toMatchObject({ status: "available", value: 1_000 });
    expect(result.daily[0].costs.fuel).toBe(1_000);
    expect(result.daily[0].costs.emi).toBe(2_000);
    expect(result.daily[0].costs.compliance).toBe(500);
    expect(result.provenance.completeness).toContainEqual(expect.objectContaining({
      source: "revenue", status: "unavailable",
      detail: expect.stringContaining("trip_financial_store_unavailable"),
    }));
    expect(result.daily[0].complete).toBe(false);
    expect([result.period.profitReadiness.status, "value" in result.period.profitReadiness]).toEqual(["unavailable", false]);
    expect(result.lifetime.targetAchievementReadiness.status).toBe("unavailable");
  });
  it("composes separately owned EMI and Compliance sources without merging their identities", async () => {
    const readModels = sources();
    const result = await new PerformanceCalculationServiceV1(readModels).calculate("2026-03-16", "2026-03-16");
    expect(readModels.emi.listDailyEmiAllocations).toHaveBeenCalledWith("2026-03-15", "2026-03-16");
    expect(readModels.compliance.listDailyComplianceAllocations).toHaveBeenCalledWith("2026-03-15", "2026-03-16");
    expect(result.daily[0].costs.emi).toBe(2_000);
    expect(result.daily[0].costs.compliance).toBe(500);
    expect(result.period.profitReadiness.status).toBe("available");
    expect(typeof result.period.profitReadiness.value).toBe("number");
    expect(result.daily[0].profitReadiness.status).toBe("available");
    expect(result.period.targetAchievementReadiness.status).toBe("unavailable");
    expect("value" in result.period.targetAchievementReadiness).toBe(false);
    expect(result.daily[0].costs["pre-business-manual-recovery"]).toBeGreaterThan(0);
    expect(result.recovery.totalPaise).toBe(3_000);
    expect(result.provenance.sourceRefs.map(row => row.sourceId)).toContain("emi");
    expect(result.provenance.sourceRefs.map(row => row.sourceId)).toContain("compliance");
  });
  it("retains Compliance when the independent EMI read is unavailable", async () => {
    const readModels = sources();
    readModels.emi.listDailyEmiAllocations = vi.fn(async () => {
      throw new Error("loan_allocation_store_unavailable");
    });
    const result = await new PerformanceCalculationServiceV1(readModels)
      .calculate("2026-03-16", "2026-03-16");
    expect(result.daily[0].costs.compliance).toBe(500);
    expect(result.provenance.completeness).toContainEqual(expect.objectContaining({
      source: "emi", status: "unavailable",
      detail: expect.stringContaining("loan_allocation_store_unavailable"),
    }));
    expect(result.daily[0].complete).toBe(false);
    expect(result.period.profitReadiness.status).toBe("unavailable");
    expect("value" in result.period.profitReadiness).toBe(false);
  });

  it("keeps EMI and Compliance out of the manual recovery display while consuming canonical daily rows", async () => {
    const readModels = sources();
    readModels.emi.listDailyEmiAllocations = vi.fn(async () => [
      { date: "2026-03-15", kind: "emi" as const, amountPaise: 100, verified: true,
        sourceRefs: [{ sourceId: "emi-before-start", revision: 2, scheduleVersion: 3 }] },
      { date: "2026-03-16", kind: "emi" as const, amountPaise: 100, verified: true,
        sourceRefs: [{ sourceId: "emi-before-start", revision: 2, scheduleVersion: 3 }] },
      { date: "2026-03-16", kind: "emi" as const, amountPaise: 2_000, verified: true,
        sourceRefs: [{ sourceId: "emi-current", revision: 1, scheduleVersion: 3 }] },
    ]);
    readModels.compliance.listDailyComplianceAllocations = vi.fn(async () => [
      { date: "2026-03-15", kind: "compliance" as const, amountPaise: 200, verified: true,
        sourceRefs: [{ sourceId: "compliance-before-start", revision: 4 },
          { sourceId: "historical-correction:compliance-premium", revision: 1 }] },
      { date: "2026-03-16", kind: "compliance" as const, amountPaise: 200, verified: true,
        sourceRefs: [{ sourceId: "compliance-before-start", revision: 4 },
          { sourceId: "historical-correction:compliance-premium", revision: 1 }] },
      { date: "2026-03-16", kind: "compliance" as const, amountPaise: 500, verified: true,
        sourceRefs: [{ sourceId: "compliance-current", revision: 1 }] },
    ]);
    const result = await new PerformanceCalculationServiceV1(readModels).calculate("2026-03-15", "2026-04-14");
    // Manual member rows remain visible; EMI and Compliance stay in their own cost categories.
    expect(result.recovery.totalPaise).toBe(3_000);
    expect(result.recovery.daily.every(row => row.origin === "manual")).toBe(true);
    expect(result.daily.find(row => row.date === "2026-03-15")?.costs.emi).toBe(100);
    expect(result.daily.find(row => row.date === "2026-03-15")?.costs.compliance).toBe(200);
    expect(result.daily.find(row => row.date === "2026-03-16")?.costs.emi).toBe(2_100);
    expect(result.daily.find(row => row.date === "2026-03-16")?.costs.compliance).toBe(700);
    expect(result.provenance.sourceRefs).toContainEqual({
      sourceId: "historical-correction:compliance-premium", revision: 1,
    });
    expect(result.provenance.sourceRefs).toContainEqual(expect.objectContaining({
      sourceId: "emi-before-start", revision: 2, scheduleVersion: 3,
    }));
  });
  it("rejects EMI or Compliance totals supplied through the manual recovery port", async () => {
    const readModels = sources();
    readModels.manualPreBusinessCosts.listDailyManualRecovery = vi.fn(async () => [
      { date: "2026-03-16", amountPaise: 1_000, sourceId: "incorrect-emi-recovery", revision: 1,
        origin: "emi" as never, note: "Must use canonical allocation rows" } as never,
    ]);
    await expect(new PerformanceCalculationServiceV1(readModels).calculate("2026-03-16", "2026-03-16"))
      .rejects.toThrow("performance_recovery_daily_source_invalid");
  });
  it("rejects cross-category source leakage instead of silently double counting", async () => {
    const readModels = sources();
    vi.mocked(readModels.operatingCosts.listDailyCosts).mockResolvedValue([
      { date: "2026-03-16", kind: "fuel", amountPaise: 100, verified: true, sourceRefs: [] },
    ]);
    vi.mocked(readModels.emi.listDailyEmiAllocations).mockResolvedValue([
      { date: "2026-03-16", kind: "compliance", amountPaise: 100, verified: true, sourceRefs: [] },
    ]);
    await expect(new PerformanceCalculationServiceV1(readModels).calculate("2026-03-16", "2026-03-16"))
      .rejects.toThrow("performance_emi_read_model_kind_invalid");
  });
  it("prepares and releases a shared source snapshot once for the full calculation", async () => {
    const base = sources();
    const snapshotIdentity = "business-settings:3:2026-03-15";
    const fixed = {
      ...base.emi,
      ...base.compliance,
      prepareSnapshot: vi.fn(async (_from: string, _to: string) => {}),
      getSnapshotIdentity: vi.fn(async () => snapshotIdentity),
      releaseSnapshot: vi.fn(),
    };
    const readModels: PerformanceCalculationReadModelsV1 = {
      ...base,
      businessSettings: {
        ...base.businessSettings,
        getSnapshotIdentity: vi.fn(async () => snapshotIdentity),
      },
      emi: fixed, compliance: fixed,
    };
    const result = await new PerformanceCalculationServiceV1(readModels).calculate("2026-03-16", "2026-03-16");
    expect(result.provenance.sourceSnapshotId).toContain(snapshotIdentity + ";performance-source-revisions:");
    expect(fixed.prepareSnapshot).toHaveBeenCalledTimes(1);
    expect(fixed.prepareSnapshot).toHaveBeenCalledWith("2026-03-15", "2026-03-16");
    expect(fixed.releaseSnapshot).toHaveBeenCalledTimes(1);
  });
  it("rejects one source appearing at two revisions inside a single calculation", async () => {
    const readModels = sources();
    vi.mocked(readModels.operatingCosts.listDailyCosts).mockResolvedValue([
      { date: "2026-03-16", kind: "fuel", amountPaise: 1_000, verified: true,
        sourceRefs: [{ sourceId: "shared-source", revision: 1 }] },
    ]);
    vi.mocked(readModels.revenue.listVerifiedDailyRevenue).mockResolvedValue([
      { date: "2026-03-16", grossFarePaise: 10_000, cancellationFeePaise: 0, verified: true,
        sourceRefs: [{ sourceId: "shared-source", revision: 2 }] },
    ]);
    await expect(new PerformanceCalculationServiceV1(readModels).calculate("2026-03-16", "2026-03-16"))
      .rejects.toThrow("performance_source_revision_conflict");
  });
  it("rejects fixed-cost and operating projections captured from different business-settings revisions", async () => {
    const base = sources();
    const readModels: PerformanceCalculationReadModelsV1 = {
      ...base,
      businessSettings: {
        ...base.businessSettings,
        getSnapshotIdentity: async () => "business-settings:4:2026-03-15",
      },
      operatingCosts: {
        ...base.operatingCosts,
        prepareSnapshot: async () => {},
        getSnapshotIdentity: async () => "business-settings:5:2026-03-15",
      },
    };
    await expect(new PerformanceCalculationServiceV1(readModels).calculate("2026-03-16", "2026-03-16"))
      .rejects.toThrow("performance_source_snapshot_revision_mismatch");
  });
  it("rejects a source snapshot identity that changes while the calculation is reading", async () => {
    const base = sources();
    let identityRead = 0;
    const getSourceSnapshotIdentity = vi.fn(async () =>
      ++identityRead === 1 ? "operating-cost-snapshot@1" : "operating-cost-snapshot@2");
    const readModels: PerformanceCalculationReadModelsV1 = {
      ...base,
      operatingCosts: {
        ...base.operatingCosts,
        prepareSnapshot: vi.fn(async () => {}),
        getSourceSnapshotIdentity,
      },
    };
    await expect(new PerformanceCalculationServiceV1(readModels).calculate("2026-03-16", "2026-03-16"))
      .rejects.toThrow("performance_source_snapshot_changed_during_calculation");
    expect(getSourceSnapshotIdentity).toHaveBeenCalledTimes(2);
  });
  it("rejects cross-source reads when the shared record repository changes mid-calculation", async () => {
    const repository = new MemoryRepository();
    const original: RecordEnvelope<{ value: string }> = {
      id: "shared-source-record", schemaVersion: 1,
      createdAt: "2026-03-16T00:00:00.000Z", updatedAt: "2026-03-16T00:00:00.000Z",
      source: "web", revision: 1, data: { value: "before" },
    };
    await repository.put(original);
    const base = sources();
    const readModels: PerformanceCalculationReadModelsV1 = {
      ...base,
      operatingCosts: {
        listDailyCosts: async () => {
          await repository.put({
            ...original, revision: 2, updatedAt: "2026-03-16T00:01:00.000Z",
            data: { value: "changed while other source reads are pending" },
          });
          return [{
            date: "2026-03-16", kind: "fuel" as const, amountPaise: 1_000, verified: true,
            sourceRefs: [{ sourceId: "shared-source-record", revision: 1 }],
          }];
        },
      },
    };
    const boundary = new PerformanceCalculationSnapshotBoundaryV1(repository);
    await expect(new PerformanceCalculationServiceV1(readModels, boundary)
      .calculate("2026-03-16", "2026-03-16"))
      .rejects.toThrow("performance_global_source_snapshot_changed_during_calculation");
  });
  it("ignores restore checkpoint and journal churn but still fences business-record revisions", async () => {
    const repository = new MemoryRepository();
    const timestamp = "2026-03-16T00:00:00.000Z";
    const internal = (id: string, revision: number): RecordEnvelope<{ status: string }> => ({
      id, schemaVersion: 1, createdAt: timestamp, updatedAt: timestamp,
      source: "integration", revision, data: { status: "pending" },
    });
    await repository.put(internal("__sam_travels_recovery_checkpoint__:restore-1", 1));
    await repository.put(internal("__sam_travels_recovery_journal__:restore-1", 1));
    await repository.put(internal("timeline-enrichment:fuel:feature:business-expenses:fuel:source-1", 1));
    await repository.put({
      id: "feature:business-expenses:fuel:source-1", schemaVersion: 1,
      createdAt: timestamp, updatedAt: timestamp, source: "integration", revision: 1,
      data: { status: "confirmed" },
    });
    const boundary = new PerformanceCalculationSnapshotBoundaryV1(repository);
    const before = await boundary.capture();
    await repository.put(internal("__sam_travels_recovery_checkpoint__:restore-1", 2));
    await repository.put(internal("__sam_travels_recovery_journal__:restore-1", 2));
    await repository.put(internal("timeline-enrichment:fuel:feature:business-expenses:fuel:source-1", 2));
    const afterNonFinancialEnrichment = await boundary.capture();
    expect(afterNonFinancialEnrichment.identity).toBe(before.identity);
    const afterRecoveryMetadata = await boundary.capture();
    expect(afterRecoveryMetadata.identity).toBe(before.identity);
    const businessRecord = await repository.get<{ status: string }>("feature:business-expenses:fuel:source-1");
    expect(businessRecord).toBeDefined();
    await repository.put({
      ...businessRecord!, revision: 2, updatedAt: "2026-03-16T00:01:00.000Z",
      data: { status: "corrected" },
    });
    const afterBusinessWrite = await boundary.capture();
    expect(afterBusinessWrite.identity).not.toBe(before.identity);
  });
  it("reconciles a corrected trip revenue revision on the next calculation snapshot", async () => {
    let record: RecordEnvelope<CompletedTripFinancialObligation> = {
      id: "work:trip-financial-obligation:corrected-trip", schemaVersion: 1,
      createdAt: "2026-04-05T10:00:00.000Z", updatedAt: "2026-04-05T10:00:00.000Z",
      source: "web", revision: 1,
      data: {
        schemaVersion: 1, tripId: "corrected-trip", kind: "completed_ride_financials",
        status: "submitted", endRideEventId: "end-corrected", createdAt: "2026-04-05T10:00:00.000Z",
        tripContext: { schemaVersion: 1, shiftId: "shift-1", driverId: "driver-1",
          assignmentId: "assignment-1", vehicleId: "vehicle-1", operationalDate: "2026-04-05" },
        farePaise: 10_000,
      },
    };
    const revenue = new PerformanceTripRevenueAdapterV1({
      submittedTripFinancialRecords: async () => [record],
    });
    const base = sources();
    const readModels: PerformanceCalculationReadModelsV1 = {
      ...base,
      revenue,
      operatingCosts: { listDailyCosts: async () => [] },
      emi: { listDailyEmiAllocations: async () => [] },
      compliance: { listDailyComplianceAllocations: async () => [] },
      manualPreBusinessCosts: { listDailyManualRecovery: async () => [] },
    };
    const service = new PerformanceCalculationServiceV1(readModels);
    const first = await service.calculate("2026-04-05", "2026-04-05");
    record = {
      ...record, revision: 2, updatedAt: "2026-04-06T08:00:00.000Z",
      data: { ...record.data, farePaise: 12_500 },
    };
    const corrected = await service.calculate("2026-04-05", "2026-04-05");
    expect(first.period.revenuePaise).toBe(10_000);
    expect(corrected.period.revenuePaise).toBe(12_500);
    expect(corrected.provenance.sourceRefs).toContainEqual({
      sourceId: record.id, revision: 2,
    });
  });
  it("recovers one idempotently persisted Admin entry through the exact 18-month anniversary", async () => {
    const repository = new MemoryRepository();
    const admin = new PerformanceAdminSettingsServiceV1(repository);
    const command = {
      commandId: "55555555-5555-4555-8555-555555555555",
      amountPaise: 18_000, note: "Launch preparation", businessDate: "2026-03-01", source: "web" as const,
    };
    const [created, retried] = await Promise.all([
      admin.createPreBusinessCost(command), admin.createPreBusinessCost(command),
    ]);
    expect(created.id).toBe(retried.id);
    expect(await admin.listEntries()).toHaveLength(1);
    const base = sources();
    const manual = (await admin.listEntries())[0];
    const from = Date.parse("2026-03-15T00:00:00.000Z");
    const to = Date.parse("2027-09-15T00:00:00.000Z");
    const days = (to - from) / 86_400_000;
    const quotient = Math.floor(manual.amountPaise / days), remainder = manual.amountPaise % days;
    const canonicalRows = Array.from({ length: days }, (_, index) => ({
      date: new Date(from + index * 86_400_000).toISOString().slice(0, 10),
      amountPaise: quotient + (index < remainder ? 1 : 0),
      sourceId: manual.sourceId, revision: manual.revision, origin: "manual" as const, note: manual.note,
      sourceRefs: [{ sourceId: manual.sourceId, revision: manual.revision }],
    }));
    const readModels: PerformanceCalculationReadModelsV1 = {
      ...base,
      revenue: { listVerifiedDailyRevenue: async () => [] },
      operatingCosts: { listDailyCosts: async () => [] },
      emi: { listDailyEmiAllocations: async () => [] },
      compliance: { listDailyComplianceAllocations: async () => [] },
      manualPreBusinessCosts: { listDailyManualRecovery: async () => canonicalRows },
    };
    const result = await new PerformanceCalculationServiceV1(readModels)
      .calculate("2027-09-15", "2027-09-15");
    expect(result.recovery.totalPaise).toBe(18_000);
    expect(result.recovery.toExclusive).toBe("2027-09-15");
    expect(result.daily).toHaveLength(1);
    expect(result.daily[0].date).toBe("2027-09-15");
    expect(result.daily[0].costs["pre-business-manual-recovery"]).toBe(0);
    expect(result.lifetime.costPaise).toBe(18_000);
  });
  it("binds Driver Target to the revisioned Admin settings snapshot", async () => {
    const repository = new MemoryRepository();
    const admin = new PerformanceAdminSettingsServiceV1(repository);
    await admin.setMonthlyDriverTargetPaise(50_000, "web");
    const base = sources();
    const readModels: PerformanceCalculationReadModelsV1 = {
      ...base, driverTarget: admin, manualPreBusinessCosts: { listDailyManualRecovery: async () => [] },
    };
    const result = await new PerformanceCalculationServiceV1(readModels)
      .calculate("2026-03-16", "2026-03-16");
    expect(result.provenance.sourceSnapshotId)
      .toContain("performance-driver-target:feature:performance:settings@1");
  });
  it("keeps the monthly target configuration read-only and unprorated for date filters", async () => {
    const readModels = sources();
    const result = await new PerformanceCalculationServiceV1(readModels).calculate("2026-03-16", "2026-03-16");
    expect(result.period.monthlyDriverTargetPaise).toBe(50_000);
    expect(readModels.driverTarget.getMonthlyTargetPaise).toHaveBeenCalledTimes(1);
  });
});
