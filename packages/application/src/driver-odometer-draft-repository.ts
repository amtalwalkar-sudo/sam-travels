import type { AtomicRecordRepository } from "../../core/src/repositories";
import type { RecordEnvelope } from "../../core/src/types";

export const DRIVER_ODOMETER_DRAFT_RECORD_ID = "__sam_travels_form_working_copy__:driver-odometer";
export type DriverOdometerDraftV1 = Readonly<{
  schemaVersion: 1;
  shiftStart: string;
  shiftEnd: string;
  boundary: string;
  activeShiftId?: string;
  updatedAt: string;
}>;

export const EMPTY_DRIVER_ODOMETER_DRAFT: DriverOdometerDraftV1 = Object.freeze({
  schemaVersion: 1, shiftStart: "", shiftEnd: "", boundary: "", updatedAt: "",
});

function assertDraft(value: unknown): asserts value is DriverOdometerDraftV1 {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("driver_odometer_draft_invalid");
  const draft = value as Record<string, unknown>;
  if (draft.schemaVersion !== 1 ||
      !["shiftStart", "shiftEnd", "boundary"].every(key => typeof draft[key] === "string" && (draft[key] as string).length <= 32) ||
      (draft.activeShiftId !== undefined && typeof draft.activeShiftId !== "string") ||
      typeof draft.updatedAt !== "string") throw new Error("driver_odometer_draft_invalid");
}

/** Durable shared working copy for shift-start, shift-end and 04:00 readings. */
export class DriverOdometerDraftRepositoryV1 {
  constructor(
    private readonly records: AtomicRecordRepository,
    private readonly source: RecordEnvelope<unknown>["source"] = "web",
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async read(): Promise<DriverOdometerDraftV1> {
    const record = await this.records.get<DriverOdometerDraftV1>(DRIVER_ODOMETER_DRAFT_RECORD_ID);
    if (!record || record.deletedAt) return EMPTY_DRIVER_ODOMETER_DRAFT;
    assertDraft(record.data);
    return record.data;
  }

  async update(patch: Partial<Pick<DriverOdometerDraftV1, "shiftStart" | "shiftEnd" | "boundary" | "activeShiftId">>): Promise<DriverOdometerDraftV1> {
    for (let attempt = 0; attempt < 8; attempt++) {
      const previous = await this.records.get<DriverOdometerDraftV1>(DRIVER_ODOMETER_DRAFT_RECORD_ID);
      const current = previous && !previous.deletedAt ? previous.data : EMPTY_DRIVER_ODOMETER_DRAFT;
      if (previous && !previous.deletedAt) assertDraft(current);
      const next: DriverOdometerDraftV1 = Object.freeze({
        ...current, ...patch, schemaVersion: 1, updatedAt: this.now(),
      });
      assertDraft(next);
      const envelope: RecordEnvelope<DriverOdometerDraftV1> = {
        id: DRIVER_ODOMETER_DRAFT_RECORD_ID, schemaVersion: 1,
        createdAt: previous?.createdAt ?? this.now(), updatedAt: next.updatedAt,
        source: this.source, revision: (previous?.revision ?? 0) + 1, data: next,
      };
      if (await this.records.compareAndSet(DRIVER_ODOMETER_DRAFT_RECORD_ID, previous?.revision ?? null, envelope)) return next;
    }
    throw new Error("driver_odometer_draft_revision_conflict");
  }

  async reconcile(state: "idle" | "active" | "other", shiftId?: string): Promise<DriverOdometerDraftV1> {
    const current = await this.read();
    if (state === "idle") {
      if (!current.shiftEnd && !current.boundary && !current.activeShiftId) return current;
      return this.update({ shiftEnd: "", boundary: "", activeShiftId: undefined });
    }
    if (state === "active") {
      if (current.activeShiftId === shiftId && current.shiftStart === "") return current;
      return this.update({ shiftStart: "", shiftEnd: current.activeShiftId === shiftId ? current.shiftEnd : "",
        boundary: current.activeShiftId === shiftId ? current.boundary : "", activeShiftId: shiftId });
    }
    return current;
  }

  async clearAfter(eventType: "shift_start" | "shift_end" | "shift_rotate", nextShiftId?: string): Promise<DriverOdometerDraftV1> {
    if (eventType === "shift_start") return this.update({ shiftStart: "", shiftEnd: "", boundary: "", activeShiftId: nextShiftId });
    if (eventType === "shift_end") return this.update({ shiftStart: "", shiftEnd: "", boundary: "", activeShiftId: undefined });
    return this.update({ shiftStart: "", shiftEnd: "", boundary: "", activeShiftId: nextShiftId });
  }
}
