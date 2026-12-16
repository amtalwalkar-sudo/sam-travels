import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RecordEnvelope } from "../packages/core/src/types";
import { createTripFinancialFormRuntimeV1 } from "../packages/application/src/trip-financial-form-runtime";
import { submitCompletedTripFinancials } from "../packages/application/src/trip-financial-service";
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
