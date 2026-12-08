import { describe, expect, it } from "vitest";
import type { AtomicRecordBatchRepository, AtomicRecordMutation } from "../packages/core/src/repositories";
import type { RecordEnvelope } from "../packages/core/src/types";
import {
  assertBusinessExpenseRecordV1, assertFuelPurchaseV1, assertBusinessExpenseEntryV1,
  calculateDailyBusinessExpenses, calculateFuelIntervals, calculateFuelCostRateHistory,
  fuelBusinessDateFromInstant,
} from "../packages/features/business-expenses";
import { BusinessExpensesService } from "../packages/application/src/business-expenses-service";

class MemoryRepository implements AtomicRecordBatchRepository {
  private rows = new Map<string, RecordEnvelope<unknown>>();
  async get<T>(id: string) { return this.rows.get(id) as RecordEnvelope<T> | undefined; }
  async put<T>(record: RecordEnvelope<T>) { this.rows.set(record.id, record as RecordEnvelope<unknown>); }
  async list<T>() { return [...this.rows.values()] as Array<RecordEnvelope<T>>; }
  async compareAndSetMany(mutations: readonly AtomicRecordMutation[]) {
    if (!mutations.length || new Set(mutations.map(item => item.id)).size !== mutations.length) throw new Error("atomic_record_batch_invalid");
    for (const item of mutations) {
      const current = this.rows.get(item.id);
      if (item.expectedRevision === null ? current !== undefined : current?.revision !== item.expectedRevision) return false;
      if (item.next.revision !== (item.expectedRevision ?? 0) + 1) throw new Error("atomic_record_batch_revision_invalid");
    }
    mutations.forEach(item => this.rows.set(item.id, item.next as RecordEnvelope<unknown>));
    return true;
  }
  async remove(id: string) { this.rows.delete(id); }
  async compareAndSet<T>(id: string, expectedRevision: number | null, next: RecordEnvelope<T>) {
    const current = this.rows.get(id);
    if (expectedRevision === null ? current !== undefined : current?.revision !== expectedRevision) return false;
    this.rows.set(id, next as RecordEnvelope<unknown>);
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
  validateRecord: assertBusinessExpenseRecordV1, validateFuelPurchase: assertFuelPurchaseV1,
  validateExpenseEntry: assertBusinessExpenseEntryV1, calculateDailyExpenses: calculateDailyBusinessExpenses,
  calculateFuelIntervals, calculateFuelCostRateHistory, fuelBusinessDateFromInstant,
};
function setup() {
  const repository = new MemoryRepository();
  const vehicles = { async getById(id: string) { return id === vehicleId ? vehicle : undefined; } };
  return {
    repository,
    service: new BusinessExpensesService(repository, domain, vehicles, () => "2026-11-15T00:00:00.000Z"),
  };
}

describe("Fuel evidence transaction boundary", () => {
  it("rolls back the Fuel purchase if its pending evidence sidecar cannot commit", async () => {
    const { service, repository } = setup();
    const uuid = "123e4567-e89b-42d3-a456-426614174097";
    const purchaseId = "feature:business-expenses:fuel:" + uuid;
    const eventId = "fuel:" + purchaseId;
    await repository.put({
      id: "location-evidence:fuel_entry:" + eventId,
      schemaVersion: 1, createdAt: "2026-11-15T00:00:00.000Z",
      updatedAt: "2026-11-15T00:00:00.000Z", source: "integration", revision: 1,
      data: { schemaVersion: 1, subjectType: "fuel_entry", subjectId: eventId,
        transitionAt: "2026-11-14T20:00:00.000Z", status: "pending",
        policyVersion: "location-evidence.v1", createdAt: "2026-11-15T00:00:00.000Z",
        updatedAt: "2026-11-15T00:00:00.000Z" },
    });
    await expect(service.createFuelPurchase({
      uuid, source: "web",
      data: { businessDate: "2026-11-15", occurredAt: "2026-11-14T20:00:00.000Z",
        vehicleId, odometerKm: 45000, pricePaisePerKg: 9000, amountPaise: 18000, partialRefill: true },
    })).rejects.toThrow("feature_record_sidecar_commit_conflict");
    expect(await repository.get(purchaseId)).toBeUndefined();
  });

  it("replays a committed Fuel purchase with its original timestamp and rejects changed payload reuse", async () => {
    const { service, repository } = setup();
    const input = {
      uuid: "123e4567-e89b-42d3-a456-426614174099", source: "web" as const,
      now: "2026-11-19T04:00:00.000Z",
      operation: { operationId: "fuel-form-operation-1", payloadFingerprint: '{"amountRupees":825,"priceRupeesPerKg":82.5}' },
      data: { businessDate: "2026-11-19", occurredAt: "2026-11-19T04:00:00.000Z",
        vehicleId, odometerKm: 45000, pricePaisePerKg: 8250, amountPaise: 82500, partialRefill: false },
    };
    const first = await service.createFuelPurchase(input);
    const replay = await service.createFuelPurchase({ ...input, now: "2026-11-19T05:00:00.000Z" });
    expect(replay).toEqual(first);
    expect(first.createdAt).toBe("2026-11-19T04:00:00.000Z");
    expect(first.data.occurredAt).toBe("2026-11-19T04:00:00.000Z");
    expect(first.data.businessDate).toBe("2026-11-19");
    expect((await repository.list()).filter(row => row.id === first.id)).toHaveLength(1);
    expect((await repository.list()).filter(row => row.id === "location-evidence:fuel_entry:fuel:" + first.id)).toHaveLength(1);
    expect(await repository.get("location-evidence:fuel_entry:fuel:" + first.id)).toMatchObject({
      data: { status: "pending", transitionAt: "2026-11-19T04:00:00.000Z" },
    });
    await expect(service.createFuelPurchase({ ...input, data: { ...input.data, amountPaise: 90000 } }))
      .rejects.toThrow("feature_record_operation_payload_conflict");
  });
});
