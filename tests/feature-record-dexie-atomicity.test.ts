import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { FeatureRecordService } from "../packages/application/src/feature-record-service";
import { DexieRecordRepository } from "../packages/storage-browser/src";
import { browserDatabase } from "../packages/storage-browser/src/database";

type Sample = { label: string; amountPaise: number };
const receiptId = (operationId: string) =>
  "__sam_travels_feature_operation__:" + encodeURIComponent(operationId);

function createService() {
  return new FeatureRecordService<Sample>(
    new DexieRecordRepository(),
    {
      featureId: "atomicity-test",
      recordIdPrefix: "feature:atomicity-test:",
      validate(value: unknown): asserts value is Sample {
        if (!value || typeof value !== "object" ||
            typeof (value as Sample).label !== "string" ||
            !Number.isSafeInteger((value as Sample).amountPaise) ||
            (value as Sample).amountPaise < 0) {
          throw new Error("atomicity_test_payload_invalid");
        }
      },
    },
    () => "2026-12-12T00:00:00.000Z",
  );
}

async function failRecordPut(id: string, operation: () => Promise<unknown>) {
  const nativePut = IDBObjectStore.prototype.put;
  let injected = false;
  IDBObjectStore.prototype.put = function(this: IDBObjectStore, value: any, key?: IDBValidKey) {
    if (!injected && this.name === "records" && value?.id === id) {
      injected = true;
      this.transaction.abort();
      throw new Error("injected_atomic_batch_failure:" + id);
    }
    return nativePut.call(this, value, key);
  } as typeof IDBObjectStore.prototype.put;
  try {
    await expect(operation()).rejects.toThrow();
  } finally {
    IDBObjectStore.prototype.put = nativePut;
  }
  expect(injected).toBe(true);
}

describe("production Dexie atomic feature-record operation receipt", () => {
  beforeEach(async () => {
    await browserDatabase.delete();
    await browserDatabase.open();
  });

  it("rolls back both the created record and operation receipt when the second batch write fails", async () => {
    const service = createService();
    const id = "feature:atomicity-test:create";
    const operation = { operationId: "atomic-create-op", payloadFingerprint: '{"amount":100}' };

    await failRecordPut(receiptId(operation.operationId), () => service.create({
      id, data: { label: "Fuel", amountPaise: 100 }, source: "web", operation,
    }));

    const records = new DexieRecordRepository();
    expect(await records.get(id)).toBeUndefined();
    expect(await records.get(receiptId(operation.operationId))).toBeUndefined();
    await browserDatabase.close();
    await browserDatabase.open();
    expect(await records.get(id)).toBeUndefined();
    expect(await records.get(receiptId(operation.operationId))).toBeUndefined();

    const created = await createService().create({
      id, data: { label: "Fuel", amountPaise: 100 }, source: "web", operation,
    });
    expect(created).toMatchObject({ id, revision: 1, data: { amountPaise: 100 } });
    expect(await records.get(receiptId(operation.operationId))).toBeDefined();
  });

  it("rolls back the updated record and receipt together, then permits the same operation retry", async () => {
    const service = createService();
    const id = "feature:atomicity-test:update";
    const original = await service.create({
      id, data: { label: "Original", amountPaise: 100 }, source: "web",
    });
    const operation = { operationId: "atomic-update-op", payloadFingerprint: '{"amount":200}' };

    await failRecordPut(receiptId(operation.operationId), () => service.update({
      id, expectedRevision: original.revision,
      data: { label: "Corrected", amountPaise: 200 }, operation,
    }));

    const records = new DexieRecordRepository();
    expect(await records.get(id)).toMatchObject({
      revision: 1, data: { label: "Original", amountPaise: 100 },
    });
    expect(await records.get(receiptId(operation.operationId))).toBeUndefined();
    await browserDatabase.close();
    await browserDatabase.open();
    expect(await records.get(id)).toMatchObject({
      revision: 1, data: { label: "Original", amountPaise: 100 },
    });
    expect(await records.get(receiptId(operation.operationId))).toBeUndefined();

    const updated = await createService().update({
      id, expectedRevision: original.revision,
      data: { label: "Corrected", amountPaise: 200 }, operation,
    });
    expect(updated).toMatchObject({ revision: 2, data: { amountPaise: 200 } });
    expect(await records.get(receiptId(operation.operationId))).toBeDefined();
  });
});
