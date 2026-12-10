import { describe, expect, it } from "vitest";
import type { RecordEnvelope } from "../packages/core/src/types";
import type { AtomicRecordRepository } from "../packages/core/src/repositories";
import { DRIVER_ODOMETER_DRAFT_RECORD_ID, DriverOdometerDraftRepositoryV1 } from "../packages/application/src/driver-odometer-draft-repository";

class MemoryRecords implements AtomicRecordRepository {
  readonly rows = new Map<string, RecordEnvelope<unknown>>();
  async get<T>(id: string) { return this.rows.get(id) as RecordEnvelope<T> | undefined; }
  async put<T>(record: RecordEnvelope<T>) { this.rows.set(record.id, record as RecordEnvelope<unknown>); }
  async list<T>() { return [...this.rows.values()] as Array<RecordEnvelope<T>>; }
  async remove(id: string) { this.rows.delete(id); }
  async compareAndSet<T>(id: string, expectedRevision: number | null, next: RecordEnvelope<T>) {
    const current = this.rows.get(id);
    if ((current?.revision ?? null) !== expectedRevision) return false;
    this.rows.set(id, next as RecordEnvelope<unknown>);
    return true;
  }
}

describe("durable Driver odometer working copy", () => {
  it("persists all three readings across repository reconstruction", async () => {
    const records = new MemoryRecords();
    const first = new DriverOdometerDraftRepositoryV1(records, "web", () => "2026-12-10T00:00:00.000Z");
    await first.update({ shiftStart: "45000", shiftEnd: "45125", boundary: "45125", activeShiftId: "shift-1" });
    const reopened = new DriverOdometerDraftRepositoryV1(records);
    await expect(reopened.read()).resolves.toMatchObject({
      shiftStart: "45000", shiftEnd: "45125", boundary: "45125", activeShiftId: "shift-1",
    });
    expect(records.rows.has(DRIVER_ODOMETER_DRAFT_RECORD_ID)).toBe(true);
  });

  it("preserves an active shift's drafts but discards readings from a different shift", async () => {
    const repository = new DriverOdometerDraftRepositoryV1(new MemoryRecords());
    await repository.update({ shiftStart: "", shiftEnd: "45125", boundary: "45125", activeShiftId: "shift-1" });
    await expect(repository.reconcile("active", "shift-1")).resolves.toMatchObject({ shiftEnd: "45125", boundary: "45125" });
    await expect(repository.reconcile("active", "shift-2")).resolves.toMatchObject({
      shiftStart: "", shiftEnd: "", boundary: "", activeShiftId: "shift-2",
    });
  });

  it("keeps a shift-start draft while idle and clears stale end/boundary readings after a completed shift", async () => {
    const repository = new DriverOdometerDraftRepositoryV1(new MemoryRecords());
    await repository.update({ shiftStart: "45000", shiftEnd: "45125", boundary: "45110", activeShiftId: "shift-1" });
    await expect(repository.reconcile("idle")).resolves.toMatchObject({
      shiftStart: "45000", shiftEnd: "", boundary: "", activeShiftId: undefined,
    });
  });

  it("clears drafts only when the caller confirms a durable shift transition", async () => {
    const repository = new DriverOdometerDraftRepositoryV1(new MemoryRecords());
    await repository.update({ shiftStart: "45000" });
    // A failed dispatch does not call clearAfter; the retryable reading remains.
    await expect(repository.read()).resolves.toMatchObject({ shiftStart: "45000" });
    await repository.clearAfter("shift_start", "shift-1");
    await expect(repository.read()).resolves.toMatchObject({
      shiftStart: "", shiftEnd: "", boundary: "", activeShiftId: "shift-1",
    });
  });

  it("rejects malformed persisted data rather than coercing it into a reading", async () => {
    const records = new MemoryRecords();
    await records.put({
      id: DRIVER_ODOMETER_DRAFT_RECORD_ID, schemaVersion: 1, createdAt: "x", updatedAt: "x",
      source: "web", revision: 1, data: { schemaVersion: 1, shiftStart: 45000, shiftEnd: "", boundary: "", updatedAt: "x" },
    });
    await expect(new DriverOdometerDraftRepositoryV1(records).read()).rejects.toThrow("driver_odometer_draft_invalid");
  });
});
