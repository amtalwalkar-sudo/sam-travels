import { afterEach, describe, expect, it, vi } from "vitest";
import { createBusinessExpenseFormSubmissionHandler } from "../apps/web/src/business-expense-form-submission";
import { FUEL_ENTRY_FORM_V1 } from "../packages/application/src";
import type { AtomicRecordBatchRepository, AtomicRecordMutation } from "../packages/core/src/repositories";
import type { RecordEnvelope } from "../packages/core/src/types";
import {
  assertBusinessExpenseRecordV1, assertFuelPurchaseV1, assertBusinessExpenseEntryV1,
  calculateDailyBusinessExpenses, calculateFuelIntervals, calculateFuelCostRateHistory,
} from "../packages/features/business-expenses";
import { BusinessExpensesService } from "../packages/application/src/business-expenses-service";

class FailOnceRepository implements AtomicRecordBatchRepository {
  private rows = new Map<string, RecordEnvelope<unknown>>();
  failNextBatch = true;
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
  async compareAndSetMany(mutations: readonly AtomicRecordMutation[]) {
    if (this.failNextBatch) {
      this.failNextBatch = false;
      throw new Error("simulated_fuel_purchase_commit_failure");
    }
    if (!mutations.length || new Set(mutations.map(item => item.id)).size !== mutations.length) {
      throw new Error("atomic_record_batch_invalid");
    }
    for (const item of mutations) {
      const current = this.rows.get(item.id);
      if (item.expectedRevision === null ? current !== undefined : current?.revision !== item.expectedRevision) return false;
      if (item.next.revision !== (item.expectedRevision ?? 0) + 1) throw new Error("atomic_record_batch_revision_invalid");
    }
    mutations.forEach(item => this.rows.set(item.id, item.next as RecordEnvelope<unknown>));
    return true;
  }
}

const vehicleId = "feature:vehicle:MH01AB1234";
const vehicle: RecordEnvelope<{ lifecycleState: string }> = {
  id: vehicleId, schemaVersion: 1, createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z", source: "web", revision: 1,
  data: { lifecycleState: "active" },
};
const domain = {
  validateRecord: assertBusinessExpenseRecordV1,
  validateFuelPurchase: assertFuelPurchaseV1,
  validateExpenseEntry: assertBusinessExpenseEntryV1,
  calculateDailyExpenses: calculateDailyBusinessExpenses,
  calculateFuelIntervals,
  calculateFuelCostRateHistory,
};

afterEach(() => vi.unstubAllGlobals());

describe("Fuel form authoritative local commit boundary", () => {
  it("retries a failed local purchase commit once and starts GPS only after durable success", async () => {
    const repository = new FailOnceRepository();
    const vehicles = { async getById(id: string) { return id === vehicleId ? vehicle : undefined; } };
    const service = new BusinessExpensesService(repository, domain, vehicles,
      () => "2026-11-19T04:00:00.000Z");
    const gpsStarts: string[] = [];
    const gpsOutcomes = vi.fn(async (_outcome: unknown) => undefined);
    const locationEnrichment = {
      async beginFuelLocationCapture(eventId: string) {
        const purchase = await repository.get(eventId.slice("fuel:".length));
        if (!purchase) throw new Error("fuel_gps_started_before_purchase_commit");
        gpsStarts.push(eventId);
      },
      recordFuelLocationCapture: gpsOutcomes,
    };
    vi.stubGlobal("navigator", {
      geolocation: {
        getCurrentPosition(_success: unknown, failure: (error: unknown) => void) {
          failure({ code: 1, message: "permission denied" });
        },
      },
    });
    const submit = createBusinessExpenseFormSubmissionHandler(service, "web", locationEnrichment as never);
    const command = {
      formId: FUEL_ENTRY_FORM_V1.id, action: "submit",
      instanceId: "123e4567-e89b-42d3-a456-426614174088",
      operationId: "fuel-local-commit-retry",
      submittedAt: "2026-11-19T04:00:00.000Z",
      payloadFingerprint: '{"amountRupees":825,"priceRupeesPerKg":82.5}',
      values: { vehicleId, odometerKm: 45000, priceRupeesPerKg: 82.5, amountRupees: 825, partialRefill: false },
    } as never;

    await expect(submit(command)).rejects.toThrow("simulated_fuel_purchase_commit_failure");
    expect((await service.listFuelPurchases())).toHaveLength(0);
    expect(gpsStarts).toEqual([]);
    expect(gpsOutcomes).not.toHaveBeenCalled();

    await submit(command);
    const purchaseId = "feature:business-expenses:fuel:123e4567-e89b-42d3-a456-426614174088";
    expect((await service.listFuelPurchases()).map(row => row.id)).toEqual([purchaseId]);
    expect(gpsStarts).toEqual(["fuel:" + purchaseId]);
    await vi.waitFor(() => expect(gpsOutcomes).toHaveBeenCalledTimes(1));
    const rows = await repository.list();
    expect(rows.filter(row => row.id === purchaseId)).toHaveLength(1);
    expect(rows.filter(row => row.id === "__sam_travels_feature_operation__:fuel-local-commit-retry")).toHaveLength(1);
  });
});
