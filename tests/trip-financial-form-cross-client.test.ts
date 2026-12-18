import { describe, expect, it } from "vitest";
import type { AtomicRecordBatchRepository, AtomicRecordMutation } from "../packages/core/src/repositories";
import type { RecordEnvelope } from "../packages/core/src/types";
import { createTripFinancialFormRuntimeV1 } from "../packages/application/src/trip-financial-form-runtime";
import type { CompletedTripFinancialObligation } from "../packages/application/src/trip-financial-service";

class SharedRecords implements AtomicRecordBatchRepository {
  readonly workingCopyValuesAtWrite: Array<Record<string, unknown>> = [];
  private failSubmittedWorkingCopyWrite = false;
  private failDraftWorkingCopyWrite = false;
  failNextSubmittedWorkingCopyWrite() { this.failSubmittedWorkingCopyWrite = true; }
  failNextDraftWorkingCopyWrite() { this.failDraftWorkingCopyWrite = true; }
  private rows = new Map<string, RecordEnvelope<unknown>>();
  async get<T>(id: string) { return this.rows.get(id) as RecordEnvelope<T> | undefined; }
  async put<T>(row: RecordEnvelope<T>) { this.rows.set(row.id, row as RecordEnvelope<unknown>); }
  async list<T>() { return [...this.rows.values()] as RecordEnvelope<T>[]; }
  async remove(id: string) { this.rows.delete(id); }
  async compareAndSet<T>(id: string, revision: number | null, next: RecordEnvelope<T>) {
    const data = next.data as Record<string, unknown>;
    if (id.startsWith("__sam_travels_form_working_copy__:")) {
      this.workingCopyValuesAtWrite.push({ ...((data.values as Record<string, unknown> | undefined) ?? {}) });
    }
    if (this.failSubmittedWorkingCopyWrite && id.startsWith("__sam_travels_form_working_copy__:") && data.status === "submitted") {
      this.failSubmittedWorkingCopyWrite = false;
      throw new Error("simulated_working_copy_ack_interruption");
    }
    if (this.failDraftWorkingCopyWrite && id.startsWith("__sam_travels_form_working_copy__:") && data.status === "in_progress") {
      this.failDraftWorkingCopyWrite = false;
      throw new Error("simulated_draft_storage_unavailable");
    }
    if ((this.rows.get(id)?.revision ?? null) !== revision) return false;
    this.rows.set(id, next as RecordEnvelope<unknown>);
    return true;
  }
  async compareAndSetMany(mutations: readonly AtomicRecordMutation[]) {
    if (new Set(mutations.map(row => row.id)).size !== mutations.length) throw new Error("atomic_record_batch_invalid");
    for (const row of mutations) {
      if ((this.rows.get(row.id)?.revision ?? null) !== row.expectedRevision ||
          row.next.revision !== (row.expectedRevision ?? 0) + 1) return false;
    }
    for (const row of mutations) this.rows.set(row.id, row.next);
    return true;
  }
}

const now = "2026-12-15T10:00:00.000Z";
function seedObligation(records: SharedRecords, tripId: string) {
  const row: RecordEnvelope<CompletedTripFinancialObligation> = {
    id: "work:trip-financial-obligation:" + tripId, schemaVersion: 1,
    createdAt: now, updatedAt: now, source: "integration", revision: 1,
    data: { schemaVersion: 1, tripId, kind: "completed_ride_financials",
      status: "pending", endRideEventId: "end-" + tripId, createdAt: now },
  };
  return records.put(row);
}

/** Mirrors the Room store's envelope + working-copy revision update. */
async function nativeEdit(
  records: SharedRecords, tripId: string, formId: string,
  values: Readonly<Record<string, unknown>>,
) {
  const id = "__sam_travels_form_working_copy__:" + formId + ":" + tripId;
  const current = await records.get<Record<string, unknown>>(id);
  if (!current) throw new Error("form_working_copy_missing");
  const copy = current.data as Record<string, unknown>;
  const nextCopy = {
    ...copy,
    revision: Number(copy.revision) + 1,
    values: { ...(copy.values as Record<string, unknown>), ...values },
    updatedAt: now,
  };
  await records.compareAndSet(id, current.revision, {
    ...current, revision: current.revision + 1, updatedAt: now, data: nextCopy,
  });
}

describe("PWA and Android trip-financial working-copy interoperability", () => {
  it("rejects a stale PWA edit after Android changes Fare, then resumes and submits Android's latest draft", async () => {
    const records = new SharedRecords();
    const tripId = "cross-client-fare-1";
    await seedObligation(records, tripId);
    const pwa = createTripFinancialFormRuntimeV1(records, "web");
    const opened = await pwa.openCompletedTripFinancialDraftCopy(tripId);
    expect(opened.revision).toBe(0); // identity is included in the first atomic write
    expect(records.workingCopyValuesAtWrite[0]).toEqual({ tripId });

    await nativeEdit(records, tripId, "work.trip-completed-financials", {
      farePaise: 12500, tollPaise: 2500, tollPayer: "driver",
    });

    await expect(pwa.updateCompletedTripFinancialDraft(
      tripId, "farePaise", 5000, opened.revision,
    )).rejects.toThrow("form_copy_revision_conflict");

    const recovered = await pwa.openCompletedTripFinancialDraftCopy(tripId);
    expect(recovered.revision).toBe(2);
    expect(recovered.values).toMatchObject({
      tripId, farePaise: 12500, tollPaise: 2500, tollPayer: "driver",
    });

    const submitted = await pwa.submitCompletedTripFinancialDraft(tripId, {
      farePaise: 12500, tollPaise: 2500, tollPayer: "driver",
    }, recovered.revision);
    expect(submitted).toMatchObject({ data: { status: "submitted", farePaise: 12500, tollPaise: 2500 } });
    const finalCopy = await pwa.openCompletedTripFinancialDraftCopy(tripId);
    expect(finalCopy.values).toMatchObject({ farePaise: 12500, tollPaise: 2500, tollPayer: "driver" });
  });

  it("does not let a stale PWA submission replace Android's latest cancellation-fee draft", async () => {
    const records = new SharedRecords();
    const tripId = "cross-client-fee-1";
    await records.put({
      id: "work:trip-financial-obligation:" + tripId, schemaVersion: 1,
      createdAt: now, updatedAt: now, source: "integration", revision: 1,
      data: { schemaVersion: 1, tripId, kind: "cancellation_fee", status: "pending",
        cancellationEventId: "cancel-" + tripId, createdAt: now,
        tripContext: { shiftId: "shift-1", driverId: "driver-1", assignmentId: "assignment-1",
          vehicleId: "vehicle-1", operationalDate: "2026-12-15" } },
    });
    const pwa = createTripFinancialFormRuntimeV1(records, "web");
    const opened = await pwa.openCancellationFeeDraftCopy(tripId);
    await nativeEdit(records, tripId, "work.trip-cancellation-fee", { cancellationFeePaise: 3500 });

    await expect(pwa.submitCancellationFeeDraft(tripId, 3500, opened.revision))
      .rejects.toThrow("form_copy_revision_conflict");

    const recovered = await pwa.openCancellationFeeDraftCopy(tripId);
    expect(recovered).toMatchObject({ revision: 2, values: { tripId, cancellationFeePaise: 3500 } });
    const submitted = await pwa.submitCancellationFeeDraft(tripId, 3500, recovered.revision);
    expect(submitted).toMatchObject({ data: { status: "submitted", feePaise: 3500 } });
  });

  it("retains a completed-trip draft after a transient write failure and retries at the same revision", async () => {
    const records = new SharedRecords();
    const tripId = "cross-client-draft-retry-fare";
    await seedObligation(records, tripId);
    const pwa = createTripFinancialFormRuntimeV1(records, "web");
    const opened = await pwa.openCompletedTripFinancialDraftCopy(tripId);
    records.failNextDraftWorkingCopyWrite();

    await expect(pwa.updateCompletedTripFinancialDraft(
      tripId, "farePaise", 9876, opened.revision,
    )).rejects.toThrow("simulated_draft_storage_unavailable");

    const afterFailure = await pwa.openCompletedTripFinancialDraftCopy(tripId);
    expect(afterFailure).toMatchObject({ revision: opened.revision, values: { tripId } });

    const retriedRevision = await pwa.updateCompletedTripFinancialDraft(
      tripId, "farePaise", 9876, afterFailure.revision,
    );
    expect(retriedRevision).toBe(afterFailure.revision + 1);
    expect(await pwa.openCompletedTripFinancialDraftCopy(tripId))
      .toMatchObject({ revision: retriedRevision, values: { tripId, farePaise: 9876 } });
  });

  it("retains a cancellation-fee draft after a transient write failure and retries at the same revision", async () => {
    const records = new SharedRecords();
    const tripId = "cross-client-draft-retry-fee";
    await records.put({
      id: "work:trip-financial-obligation:" + tripId, schemaVersion: 1,
      createdAt: now, updatedAt: now, source: "integration", revision: 1,
      data: { schemaVersion: 1, tripId, kind: "cancellation_fee", status: "pending",
        cancellationEventId: "cancel-" + tripId, createdAt: now,
        tripContext: { shiftId: "shift-1", driverId: "driver-1", assignmentId: "assignment-1",
          vehicleId: "vehicle-1", operationalDate: "2026-12-15" } },
    });
    const pwa = createTripFinancialFormRuntimeV1(records, "web");
    const opened = await pwa.openCancellationFeeDraftCopy(tripId);
    records.failNextDraftWorkingCopyWrite();

    await expect(pwa.updateCancellationFeeDraft(
      tripId, 7654, opened.revision,
    )).rejects.toThrow("simulated_draft_storage_unavailable");

    const afterFailure = await pwa.openCancellationFeeDraftCopy(tripId);
    expect(afterFailure).toMatchObject({ revision: opened.revision, values: { tripId } });

    const retriedRevision = await pwa.updateCancellationFeeDraft(
      tripId, 7654, afterFailure.revision,
    );
    expect(retriedRevision).toBe(afterFailure.revision + 1);
    expect(await pwa.openCancellationFeeDraftCopy(tripId))
      .toMatchObject({ revision: retriedRevision, values: { tripId, cancellationFeePaise: 7654 } });
  });

  it("recovers a completed-ride submission committed before the working copy could be acknowledged", async () => {
    const records = new SharedRecords();
    const tripId = "cross-client-interrupted-fare-1";
    await seedObligation(records, tripId);
    const pwa = createTripFinancialFormRuntimeV1(records, "web");
    const opened = await pwa.openCompletedTripFinancialDraftCopy(tripId);
    const values = { farePaise: 14500, tollPaise: 1800, tollPayer: "driver" as const, parkingPaise: 500, parkingPayer: "customer" as const };
    records.failNextSubmittedWorkingCopyWrite();

    await expect(pwa.submitCompletedTripFinancialDraft(tripId, values, opened.revision))
      .rejects.toThrow("simulated_working_copy_ack_interruption");

    const pendingCopy = await pwa.openCompletedTripFinancialDraftCopy(tripId);
    expect(pendingCopy.revision).toBe(opened.revision + Object.keys(values).length + 1);
    expect(pendingCopy.values).toMatchObject(values);
    expect((await records.get<CompletedTripFinancialObligation>("work:trip-financial-obligation:" + tripId)))
      .toMatchObject({ revision: 2, data: { status: "submitted", operationId: expect.any(String), ...values } });
    expect(await records.get("work:trip-financial-continuation:" + tripId)).toBeDefined();

    const restartedPwa = createTripFinancialFormRuntimeV1(records, "web");
    const replay = await restartedPwa.submitCompletedTripFinancialDraft(tripId, values, opened.revision);
    expect(replay).toMatchObject({ revision: 2, data: { status: "submitted", ...values } });
    const completedCopy = await restartedPwa.openCompletedTripFinancialDraftCopy(tripId);
    expect(completedCopy.revision).toBe(pendingCopy.revision + 1);
    expect(await restartedPwa.listPendingCompletedTripFinancials()).toHaveLength(0);
    expect((await records.list()).filter(row => row.id.startsWith("work:trip-financial-continuation:"))).toHaveLength(1);
  });

  it("recovers a cancellation-fee submission committed before the working copy could be acknowledged", async () => {
    const records = new SharedRecords();
    const tripId = "cross-client-interrupted-fee-1";
    await records.put({
      id: "work:trip-financial-obligation:" + tripId, schemaVersion: 1,
      createdAt: now, updatedAt: now, source: "integration", revision: 1,
      data: { schemaVersion: 1, tripId, kind: "cancellation_fee", status: "pending",
        cancellationEventId: "cancel-" + tripId, createdAt: now,
        tripContext: { shiftId: "shift-1", driverId: "driver-1", assignmentId: "assignment-1",
          vehicleId: "vehicle-1", operationalDate: "2026-12-15" } },
    });
    const pwa = createTripFinancialFormRuntimeV1(records, "web");
    const opened = await pwa.openCancellationFeeDraftCopy(tripId);
    records.failNextSubmittedWorkingCopyWrite();

    await expect(pwa.submitCancellationFeeDraft(tripId, 4200, opened.revision))
      .rejects.toThrow("simulated_working_copy_ack_interruption");

    const pendingCopy = await pwa.openCancellationFeeDraftCopy(tripId);
    expect(pendingCopy.revision).toBe(opened.revision + 2); // fee field update + durable pending intent
    expect((await records.get("work:trip-financial-obligation:" + tripId)))
      .toMatchObject({ revision: 2, data: { status: "submitted", feePaise: 4200, operationId: expect.any(String) } });
    const restartedPwa = createTripFinancialFormRuntimeV1(records, "web");
    const replay = await restartedPwa.submitCancellationFeeDraft(tripId, 4200, opened.revision);
    expect(replay).toMatchObject({ revision: 2, data: { status: "submitted", feePaise: 4200 } });
    const completedCopy = await restartedPwa.openCancellationFeeDraftCopy(tripId);
    expect(completedCopy.revision).toBe(pendingCopy.revision + 1);
    expect((await records.list()).filter(row => row.id.startsWith("work:trip-financial-continuation:"))).toHaveLength(1);
  });

});
