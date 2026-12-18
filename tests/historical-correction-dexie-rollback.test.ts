import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { DexieRecordRepository } from "../packages/storage-browser/src/index";
import type { RecordEnvelope } from "../packages/core/src/types";
import { HistoricalCorrectionService } from "../packages/application/src/historical-correction-service";

type Sample = { createdBy: string; amountPaise: number; note: string };
const NOW = "2026-11-11T10:00:00.000Z";
const targetId = "feature:sample:record-1";

function original(): RecordEnvelope<Sample> {
  return {
    id: targetId,
    schemaVersion: 1,
    createdAt: NOW,
    updatedAt: NOW,
    source: "web",
    revision: 1,
    data: { createdBy: "driver-1", amountPaise: 10000, note: "original note" },
  };
}

describe("Historical Correction production Dexie rollback", () => {
  it("rolls back the correction event and chain head across database reopen", async () => {
    await browserDatabase.records.clear();
    const records = new DexieRecordRepository();
    await records.put(original());
    const service = new HistoricalCorrectionService(
      records,
      { currentActor: async () => ({ role: "driver", actorId: "driver-1" }) },
      { resolve: async () => ({
        featureId: "sample",
        originalAuthorId: "driver-1",
        allowedFieldPaths: ["amountPaise"],
        validateProjectedData: (value: unknown) => {
          const row = value as Sample;
          if (!Number.isSafeInteger(row.amountPaise) || row.amountPaise < 0) {
            throw new Error("sample_projection_invalid");
          }
        },
      }) },
      "web",
      () => NOW,
    );
    const correctionId = "historical-correction:dexie-failure";
    const headId = "historical-correction-chain:" + encodeURIComponent(targetId);
    const table = browserDatabase.records as unknown as {
      bulkPut: (...args: unknown[]) => Promise<unknown>;
    };
    const originalBulkPut = table.bulkPut;
    table.bulkPut = async (...args: unknown[]) => {
      await originalBulkPut.apply(table, args);
      throw new Error("injected_historical_correction_after_bulk_put");
    };
    try {
      await expect(service.submit({
        correctionId: "dexie-failure",
        targetRecordId: targetId,
        expectedTargetRevision: 1,
        expectedChainRevision: 0,
        fieldPath: "amountPaise",
        afterValue: 12500,
        reason: "Verify production adapter rollback",
      })).rejects.toThrow("injected_historical_correction_after_bulk_put");
    } finally {
      table.bulkPut = originalBulkPut;
    }

    expect(await records.get(correctionId)).toBeUndefined();
    expect(await records.get(headId)).toBeUndefined();
    expect((await records.get<Sample>(targetId))?.data.amountPaise).toBe(10000);
    await browserDatabase.close();
    await browserDatabase.open();
    const reopened = new DexieRecordRepository();
    expect(await reopened.get(correctionId)).toBeUndefined();
    expect(await reopened.get(headId)).toBeUndefined();
    expect((await reopened.get<Sample>(targetId))?.data.amountPaise).toBe(10000);
    await browserDatabase.records.clear();
  });
});
