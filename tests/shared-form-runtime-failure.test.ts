import { describe, expect, it } from "vitest";
import { VEHICLE_FORM_V1 } from "../packages/application/src/admin-form-definitions";
import {
  SharedFormRuntime,
  type FormWorkingCopy,
  type FormWorkingCopyRepository,
} from "../packages/application/src/shared-form-runtime";

class MemoryCopies implements FormWorkingCopyRepository {
  private readonly rows = new Map<string, FormWorkingCopy>();
  async get(formId: string, instanceId: string) { return this.rows.get(formId + ":" + instanceId); }
  async list(formId: string) { return [...this.rows.values()].filter(copy => copy.formId === formId); }
  async put(copy: FormWorkingCopy, expectedRevision?: number) {
    const key = copy.formId + ":" + copy.instanceId;
    const current = this.rows.get(key);
    if (expectedRevision !== undefined && current?.revision !== expectedRevision) throw new Error("form_copy_revision_conflict");
    if (expectedRevision === undefined && current) throw new Error("form_copy_already_exists");
    this.rows.set(key, copy);
  }
  async remove(formId: string, instanceId: string) { this.rows.delete(formId + ":" + instanceId); }
}

describe("shared Admin form failure lifecycle", () => {
  it("retains a rejected Admin Save as pending and retries with the same operation identity", async () => {
    const copies = new MemoryCopies();
    const dispatched: Array<{
      operationId: string; payloadFingerprint: string; submittedAt: string;
      action: string; values: Readonly<Record<string, unknown>>;
    }> = [];
    let attempts = 0;
    const runtime = new SharedFormRuntime(copies, {
      submit: async command => {
        dispatched.push(command);
        attempts += 1;
        if (attempts === 1) throw new Error("authoritative_save_rejected");
        return { accepted: true, operationId: command.operationId };
      },
    }, () => "2026-12-03T12:00:00.000Z", () => "admin-save-operation-1");

    let copy = await runtime.open(VEHICLE_FORM_V1, "vehicle-save-retry");
    copy = await runtime.update(VEHICLE_FORM_V1, copy, "registrationNumber", "MH01AB1234");
    await expect(runtime.save(VEHICLE_FORM_V1, copy)).rejects.toThrow("authoritative_save_rejected");

    const pending = await copies.get(VEHICLE_FORM_V1.id, "vehicle-save-retry");
    expect(pending).toMatchObject({
      status: "pending", revision: 2, operationId: "admin-save-operation-1",
      values: { registrationNumber: "MH01AB1234" },
      submission: {
        action: "save", submittedAt: "2026-12-03T12:00:00.000Z",
        values: { registrationNumber: "MH01AB1234" },
      },
    });
    expect(await runtime.listDrafts(VEHICLE_FORM_V1)).toEqual([pending]);
    expect(dispatched).toHaveLength(1);

    const result = await runtime.save(VEHICLE_FORM_V1, pending!);
    expect(result).toEqual({ accepted: true, operationId: "admin-save-operation-1" });
    expect(dispatched).toHaveLength(2);
    expect(dispatched[1]).toEqual(dispatched[0]);
    expect(await copies.get(VEHICLE_FORM_V1.id, "vehicle-save-retry")).toMatchObject({
      status: "saved", revision: 3, operationId: "admin-save-operation-1",
      values: { registrationNumber: "MH01AB1234" },
    });
  });


});
