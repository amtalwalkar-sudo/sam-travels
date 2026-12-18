import { describe, expect, it } from "vitest";
import "fake-indexeddb/auto";
import { DexieRecordRepository } from "../packages/storage-browser/src/index";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { HistoricalCorrectionService } from "../packages/application/src/historical-correction-service";

const NOW = "2026-11-11T10:00:00.000Z";

describe("Maintenance historical correction IndexedDB transaction", () => {
  it("rolls back a failed IndexedDB correction append and retries the same Maintenance operation exactly once", async () => {
    await browserDatabase.records.clear();
    const records = new DexieRecordRepository();
    const targetRecordId = "feature:maintenance:expense:atomic-failure";
    const correctionId = "maintenance-atomic-retry";
    const chainHeadId = "historical-correction-chain:" + encodeURIComponent(targetRecordId);
    const recordedAt = NOW;
    await records.put({
      id: targetRecordId, schemaVersion: 1, createdAt: recordedAt, updatedAt: recordedAt,
      source: "web", revision: 1, createdBy: { personId: "driver-1", role: "driver" },
      data: { schemaVersion: 1, kind: "expense", vehicleId: "feature:vehicle:vehicle-1",
        expenseDate: "2026-11-10", expenseName: "Repair", description: "Original receipt", amountPaise: 10000 },
    });
    const service = new HistoricalCorrectionService(
      records,
      { currentActor: async () => ({ role: "admin", actorId: "admin-1" }) },
      { resolve: async target => {
        const data = target.data as Record<string, unknown>;
        if (target.id !== targetRecordId || data.kind !== "expense") throw new Error("maintenance_correction_target_invalid");
        return { featureId: "maintenance", allowedFieldPaths: ["amountPaise"],
          validateProjectedData: value => {
            const projected = value as Record<string, unknown>;
            if (projected.kind !== "expense" || !Number.isSafeInteger(projected.amountPaise) ||
                (projected.amountPaise as number) < 0) throw new Error("maintenance_expense_correction_value_invalid");
          } };
      } },
      "web",
      () => recordedAt,
    );
    const input = {
      correctionId, targetRecordId, expectedTargetRevision: 1, expectedChainRevision: 0,
      fieldPath: "amountPaise", afterValue: 15000, reason: "Verified against final receipt",
      businessEffectiveDate: "2026-11-10",
    } as const;

    const nativePut = IDBObjectStore.prototype.put;
    let injected = false;
    IDBObjectStore.prototype.put = function(this: IDBObjectStore, value: any, key?: IDBValidKey) {
      if (!injected && this.name === "records" &&
          (value as { id?: string } | null)?.id === chainHeadId) {
        injected = true;
        this.transaction.abort();
        throw new Error("injected_maintenance_correction_commit_failure");
      }
      return nativePut.call(this, value, key);
    } as typeof IDBObjectStore.prototype.put;
    try {
      await expect(service.submit(input)).rejects.toThrow();
    } finally {
      IDBObjectStore.prototype.put = nativePut;
    }

    expect(injected).toBe(true);
    expect(await records.get("historical-correction:" + correctionId)).toBeUndefined();
    expect(await records.get(chainHeadId)).toBeUndefined();
    expect((await records.get<{ amountPaise: number }>(targetRecordId))?.data.amountPaise).toBe(10000);
    expect(await service.listForTarget(targetRecordId)).toEqual([]);

    const retry = await service.submit(input);
    const replay = await service.submit(input);
    const history = await service.listForTarget(targetRecordId);
    expect(retry).toMatchObject({ chainRevision: 1, currentData: { amountPaise: 15000 } });
    expect(replay.correction.correctionId).toBe(correctionId);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      correctionId, chainRevision: 1, beforeValue: 10000, afterValue: 15000,
      actor: { role: "admin", actorId: "admin-1" },
      reason: "Verified against final receipt",
    });
    expect(await records.get(chainHeadId)).toMatchObject({
      revision: 1, data: { chainRevision: 1, headCorrectionId: correctionId },
    });
    expect((await records.get<{ amountPaise: number }>(targetRecordId))?.data.amountPaise).toBe(10000);
    await browserDatabase.records.clear();
  });
});
