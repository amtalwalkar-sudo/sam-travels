import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RecordEnvelope } from "../packages/core/src/types";
import { createTripFinancialFormRuntimeV1 } from "../packages/application/src/trip-financial-form-runtime";
import { submitCompletedTripFinancials, TripFinancialService } from "../packages/application/src/trip-financial-service";
import { tripFinancialContinuationId } from "../packages/domain/src/trip-financial-continuation";
import type {
  CancellationFeeObligation,
  CompletedTripFinancialObligation,
} from "../packages/application/src/trip-financial-service";
import { createBrowserDatabase } from "../packages/storage-browser/src/database";
import { DexieRecordRepository } from "../packages/storage-browser/src";

const now = "2026-12-16T04:30:00.000Z";
const database = createBrowserDatabase("trip-financial-dexie-cross-client-acceptance");
const records = new DexieRecordRepository(database);

async function seedFare(tripId: string) {
  const row: RecordEnvelope<CompletedTripFinancialObligation> = {
    id: "work:trip-financial-obligation:" + tripId,
    schemaVersion: 1, createdAt: now, updatedAt: now, source: "android", revision: 1,
    data: {
      schemaVersion: 1, tripId, kind: "completed_ride_financials", status: "pending",
      endRideEventId: "end-" + tripId, createdAt: now,
    },
  };
  await records.put(row);
}

async function seedCancellationFee(tripId: string) {
  const row: RecordEnvelope<CancellationFeeObligation> = {
    id: "work:trip-financial-obligation:" + tripId,
    schemaVersion: 1, createdAt: now, updatedAt: now, source: "android", revision: 1,
    data: {
      schemaVersion: 1, tripId, kind: "cancellation_fee", status: "pending",
      cancellationEventId: "cancel-" + tripId, createdAt: now,
      tripContext: {
        schemaVersion: 1, shiftId: "shift-1", driverId: "driver-1",
        assignmentId: "assignment-1", vehicleId: "vehicle-1", operationalDate: "2026-12-16",
      },
    },
  };
  await records.put(row);
}

/** Apply the same shared working-copy envelope mutation made by the Room adapter. */
async function editFromNativeClient(
  formId: string,
  tripId: string,
  values: Readonly<Record<string, unknown>>,
) {
  const id = "__sam_travels_form_working_copy__:" + encodeURIComponent(formId) + ":" + encodeURIComponent(tripId);
  const current = await records.get<Record<string, unknown>>(id);
  if (!current) throw new Error("form_working_copy_missing");
  const copy = current.data;
  const editAt = new Date(Date.now() + 1000).toISOString();
  const next = {
    ...copy,
    revision: Number(copy.revision) + 1,
    values: { ...(copy.values as Record<string, unknown>), ...values },
    updatedAt: editAt,
  };
  const saved = await records.compareAndSet(id, current.revision, {
    ...current, revision: current.revision + 1, updatedAt: editAt, source: "android", data: next,
  });
  if (!saved) throw new Error("form_copy_revision_conflict");
}

describe("real Dexie trip-financial cross-client acceptance", () => {
  beforeEach(async () => {
    database.close();
    await database.delete();
    await database.open();
  });

  afterEach(() => database.close());

  it("reopens a Room-authored Fare draft, rejects the stale PWA revision, and submits once", async () => {
    const tripId = "dexie-room-fare-recovery";
    await seedFare(tripId);
    const pwa = createTripFinancialFormRuntimeV1(records, "web");
    const opened = await pwa.openCompletedTripFinancialDraftCopy(tripId);
    expect(opened.revision).toBe(1);

    const values = { farePaise: 12500, tollPaise: 2500, tollPayer: "driver" as const };
    await editFromNativeClient("work.trip-completed-financials", tripId, values);

    await expect(pwa.updateCompletedTripFinancialDraft(
      tripId, "farePaise", 5000, opened.revision,
    )).rejects.toThrow("form_copy_revision_conflict");

    const recovered = await pwa.openCompletedTripFinancialDraftCopy(tripId);
    expect(recovered).toMatchObject({ revision: 2, values: { tripId, ...values } });
    const submitted = await pwa.submitCompletedTripFinancialDraft(tripId, values);
    expect(submitted).toMatchObject({ data: { status: "submitted", ...values } });

    const obligation = await records.get<CompletedTripFinancialObligation>("work:trip-financial-obligation:" + tripId);
    const continuation = await records.get("work:trip-financial-continuation:" + tripId);
    expect(obligation?.revision).toBe(2);
    expect(obligation?.data).toMatchObject({ status: "submitted", operationId: expect.any(String), ...values });
    expect(continuation?.revision).toBe(1);

    database.close();
    await database.open();
    const restartedPwa = createTripFinancialFormRuntimeV1(records, "web");
    const savedObligation = await records.get<CompletedTripFinancialObligation>("work:trip-financial-obligation:" + tripId);
    const replay = await submitCompletedTripFinancials(records, "web", tripId, values, savedObligation!.data.operationId!, () => now);
    expect(replay).toMatchObject({ revision: 2, data: { status: "submitted", ...values } });
    expect(await restartedPwa.openCompletedTripFinancialDraftCopy(tripId)).toMatchObject({ values: { tripId, ...values } });
    expect((await records.list()).filter(row => row.id.startsWith("work:trip-financial-continuation:"))).toHaveLength(1);
  });

  it("rejects malformed Android-authored working-copy identity and pending intent exactly like Room", async () => {
    const fareTripId = "dexie-malformed-android-fare";
    await seedFare(fareTripId);
    const pwa = createTripFinancialFormRuntimeV1(records, "web");
    await pwa.openCompletedTripFinancialDraftCopy(fareTripId);
    const fareId = "__sam_travels_form_working_copy__:work.trip-completed-financials:" + fareTripId;
    const fareRow = await records.get<Record<string, unknown>>(fareId);
    expect(fareRow).toBeDefined();
    await records.put({
      ...fareRow!,
      source: "android",
      revision: fareRow!.revision + 1,
      data: { ...(fareRow!.data as Record<string, unknown>), operationId: "" },
    });
    await expect(pwa.openCompletedTripFinancialDraftCopy(fareTripId))
      .rejects.toThrow("form_working_copy_invalid");

    const feeTripId = "dexie-malformed-android-fee";
    await seedCancellationFee(feeTripId);
    await pwa.openCancellationFeeDraftCopy(feeTripId);
    const feeId = "__sam_travels_form_working_copy__:work.trip-cancellation-fee:" + feeTripId;
    const feeRow = await records.get<Record<string, unknown>>(feeId);
    expect(feeRow).toBeDefined();
    await records.put({
      ...feeRow!,
      source: "android",
      revision: feeRow!.revision + 1,
      data: {
        ...(feeRow!.data as Record<string, unknown>),
        status: "pending",
        submission: {
          action: "submit",
          submittedAt: now,
          values: { tripId: feeTripId },
        },
      },
    });
    await expect(pwa.openCancellationFeeDraftCopy(feeTripId))
      .rejects.toThrow("form_working_copy_invalid");
  });

  it("reopens a Room-authored Cancellation Fee draft, rejects the stale PWA revision, and submits once", async () => {
    const tripId = "dexie-room-cancellation-recovery";
    await seedCancellationFee(tripId);
    const pwa = createTripFinancialFormRuntimeV1(records, "web");
    const opened = await pwa.openCancellationFeeDraftCopy(tripId);
    expect(opened.revision).toBe(1);

    await editFromNativeClient("work.trip-cancellation-fee", tripId, { cancellationFeePaise: 3500 });
    await expect(pwa.submitCancellationFeeDraft(tripId, 3500, opened.revision))
      .rejects.toThrow("form_copy_revision_conflict");

    const recovered = await pwa.openCancellationFeeDraftCopy(tripId);
    expect(recovered).toMatchObject({ revision: 2, values: { tripId, cancellationFeePaise: 3500 } });
    const submitted = await pwa.submitCancellationFeeDraft(tripId, 3500);
    expect(submitted).toMatchObject({ data: { status: "submitted", feePaise: 3500 } });

    const obligation = await records.get<CancellationFeeObligation>("work:trip-financial-obligation:" + tripId);
    expect(obligation?.revision).toBe(2);
    expect(obligation?.data).toMatchObject({ status: "submitted", operationId: expect.any(String), feePaise: 3500 });
    expect((await records.list()).filter(row => row.id.startsWith("work:trip-financial-continuation:"))).toHaveLength(1);

    database.close();
    await database.open();
    const restartedPwa = createTripFinancialFormRuntimeV1(records, "web");
    const savedObligation = await records.get<CancellationFeeObligation>("work:trip-financial-obligation:" + tripId);
    const replay = await restartedPwa.financials.submitCancellationFee(tripId, 3500, savedObligation!.data.operationId!);
    expect(replay).toMatchObject({ revision: 2, data: { status: "submitted", feePaise: 3500 } });
    expect(await restartedPwa.openCancellationFeeDraftCopy(tripId)).toMatchObject({ values: { tripId, cancellationFeePaise: 3500 } });
    expect((await records.list()).filter(row => row.id.startsWith("work:trip-financial-continuation:"))).toHaveLength(1);
  });
});

describe("Dexie financial atomicity and concurrent submission parity", () => {
  beforeEach(async () => {
    database.close();
    await database.delete();
    await database.open();
  });

  afterEach(() => database.close());

  const fareValues = { farePaise: 12345, tollPaise: 500, tollPayer: "customer" as const };

  it("rolls back Fare and continuation together when the continuation write aborts", async () => {
    const tripId = "dexie-fare-atomic-abort";
    await seedFare(tripId);
    const continuationId = tripFinancialContinuationId(tripId);
    const table = database.records as unknown as { bulkPut: (...args: unknown[]) => Promise<unknown> };
    const originalBulkPut = table.bulkPut;
    table.bulkPut = async (...args: unknown[]) => {
      await originalBulkPut.apply(table, args);
      throw new Error("injected_dexie_continuation_failure");
    };

    try {
      await expect(submitCompletedTripFinancials(
        records, "web", tripId, fareValues, "fare_atomic_operation", () => now,
      )).rejects.toThrow("injected_dexie_continuation_failure");
    } finally {
      table.bulkPut = originalBulkPut;
    }

    expect(await records.get<CompletedTripFinancialObligation>("work:trip-financial-obligation:" + tripId))
      .toMatchObject({ revision: 1, data: { status: "pending" } });
    expect(await records.get(continuationId)).toBeUndefined();

    const retry = await submitCompletedTripFinancials(
      records, "web", tripId, fareValues, "fare_atomic_operation", () => now,
    );
    expect(retry).toMatchObject({ revision: 2, data: { status: "submitted", operationId: "fare_atomic_operation" } });
    expect((await records.list()).filter(row => row.id === continuationId)).toHaveLength(1);
  });

  it("rolls back Cancellation Fee and continuation together when the continuation write aborts", async () => {
    const tripId = "dexie-fee-atomic-abort";
    await seedCancellationFee(tripId);
    const continuationId = tripFinancialContinuationId(tripId);
    const table = database.records as unknown as { bulkPut: (...args: unknown[]) => Promise<unknown> };
    const originalBulkPut = table.bulkPut;
    table.bulkPut = async (...args: unknown[]) => {
      await originalBulkPut.apply(table, args);
      throw new Error("injected_dexie_continuation_failure");
    };

    try {
      await expect(new TripFinancialService(records, "web", () => now)
        .submitCancellationFee(tripId, 3500, "fee_atomic_operation"))
        .rejects.toThrow("injected_dexie_continuation_failure");
    } finally {
      table.bulkPut = originalBulkPut;
    }

    expect(await records.get<CancellationFeeObligation>("work:trip-financial-obligation:" + tripId))
      .toMatchObject({ revision: 1, data: { status: "pending" } });
    expect(await records.get(continuationId)).toBeUndefined();

    const retry = await new TripFinancialService(records, "web", () => now)
      .submitCancellationFee(tripId, 3500, "fee_atomic_operation");
    expect(retry).toMatchObject({ revision: 2, data: { status: "submitted", operationId: "fee_atomic_operation" } });
    expect((await records.list()).filter(row => row.id === continuationId)).toHaveLength(1);
  });

  it("serializes concurrent same-operation Fare submissions to one obligation and continuation", async () => {
    const tripId = "dexie-fare-concurrent-replay";
    await seedFare(tripId);
    const submit = () => submitCompletedTripFinancials(
      records, "web", tripId, fareValues, "fare_same_operation", () => now,
    );
    const results = await Promise.all([submit(), submit(), submit()]);
    expect(results.map(row => row.revision)).toEqual([2, 2, 2]);
    expect((await records.get<CompletedTripFinancialObligation>("work:trip-financial-obligation:" + tripId))?.data)
      .toMatchObject({ status: "submitted", operationId: "fare_same_operation", ...fareValues });
    expect((await records.list()).filter(row => row.id === tripFinancialContinuationId(tripId))).toHaveLength(1);
  });

  it("serializes concurrent same-operation Cancellation Fee submissions to one continuation", async () => {
    const tripId = "dexie-fee-concurrent-replay";
    await seedCancellationFee(tripId);
    const service = new TripFinancialService(records, "web", () => now);
    const submit = () => service.submitCancellationFee(tripId, 3500, "fee_same_operation");
    const results = await Promise.all([submit(), submit(), submit()]);
    expect(results.map(row => row.revision)).toEqual([2, 2, 2]);
    expect((await records.get<CancellationFeeObligation>("work:trip-financial-obligation:" + tripId))?.data)
      .toMatchObject({ status: "submitted", operationId: "fee_same_operation", feePaise: 3500 });
    expect((await records.list()).filter(row => row.id === tripFinancialContinuationId(tripId))).toHaveLength(1);
  });

  it("rejects competing concurrent Cancellation Fee operations without overwriting the winner", async () => {
    const tripId = "dexie-fee-competing-operations";
    await seedCancellationFee(tripId);
    const pwa = new TripFinancialService(records, "web", () => now);
    const native = new TripFinancialService(records, "android", () => now);
    const outcomes = await Promise.allSettled([
      pwa.submitCancellationFee(tripId, 12500, "fee_pwa_operation"),
      native.submitCancellationFee(tripId, 25000, "fee_native_operation"),
    ]);
    expect(outcomes.filter(row => row.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter(row => row.status === "rejected")).toHaveLength(1);
    const saved = await records.get<CancellationFeeObligation>("work:trip-financial-obligation:" + tripId);
    expect(saved).toMatchObject({ revision: 2, data: { status: "submitted" } });
    expect(["fee_pwa_operation", "fee_native_operation"]).toContain(saved?.data.operationId);
    expect([12500, 25000]).toContain(saved?.data.feePaise);
    expect((await records.list()).filter(row => row.id === tripFinancialContinuationId(tripId))).toHaveLength(1);
  });
});
