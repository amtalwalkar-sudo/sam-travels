import { describe, expect, it } from "vitest";
import type { AtomicRecordBatchRepository, AtomicRecordMutation } from "../packages/core/src/repositories";
import type { RecordEnvelope } from "../packages/core/src/types";
import { createTripFinancialFormRuntimeV1 } from "../packages/application/src/trip-financial-form-runtime";
import type { CompletedTripFinancialObligation } from "../packages/application/src/trip-financial-service";

class SharedRecords implements AtomicRecordBatchRepository {
  private rows = new Map<string, RecordEnvelope<unknown>>();
  async get<T>(id: string) { return this.rows.get(id) as RecordEnvelope<T> | undefined; }
  async put<T>(row: RecordEnvelope<T>) { this.rows.set(row.id, row as RecordEnvelope<unknown>); }
  async list<T>() { return [...this.rows.values()] as RecordEnvelope<T>[]; }
  async remove(id: string) { this.rows.delete(id); }
  async compareAndSet<T>(id: string, revision: number | null, next: RecordEnvelope<T>) {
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
    expect(opened.revision).toBe(1); // opening seeds the shared tripId field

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
});
