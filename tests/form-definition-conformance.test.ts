import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { ALL_FORM_DEFINITIONS } from "../packages/application/src/form-definition-inventory";
import { RecordFormWorkingCopyRepository } from "../packages/application/src/record-form-working-copy-repository";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { DexieRecordRepository } from "../packages/storage-browser/src";
import {
  SharedFormRuntime, validateFormValues,
  type FormDefinition, type FormWorkingCopy, type FormWorkingCopyRepository,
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

function validValue(field: FormDefinition["fields"][number]): unknown {
  if (field.type === "text") return "valid value";
  if (field.type === "number") return 1;
  if (field.type === "date") return "2026-11-14";
  if (field.type === "time") return "09:30";
  if (field.type === "select") return field.options?.[0];
  return false;
}
function invalidValue(field: FormDefinition["fields"][number]): unknown {
  if (field.type === "text") return 42;
  if (field.type === "number") return "1";
  if (field.type === "date") return "2026-02-30";
  if (field.type === "time") return "25:60";
  if (field.type === "select") return "__invalid_option__";
  return "false";
}

describe("all canonical forms: shared field and lifecycle conformance", () => {
  it("validates every field and recovers/submits every versioned form through the shared runtime", async () => {
    expect(ALL_FORM_DEFINITIONS).toHaveLength(19);
    for (const form of ALL_FORM_DEFINITIONS) {
      const values = Object.fromEntries(form.fields.map(field => [field.id, validValue(field)]));
      expect(validateFormValues(form, values), form.id + " valid field values").toEqual([]);

      for (const field of form.fields) {
        const value = { ...values, [field.id]: invalidValue(field) };
        expect(validateFormValues(form, value).some(issue =>
          issue.fieldId === field.id && issue.code !== "required"), form.id + "." + field.id + " invalid type/value").toBe(true);
        if (field.required) {
          const missing = { ...values };
          delete missing[field.id];
          expect(validateFormValues(form, missing), form.id + "." + field.id + " requiredness")
            .toContainEqual(expect.objectContaining({ fieldId: field.id, code: "required" }));
        }
        if (field.type === "text" && field.maxLength !== undefined) {
          expect(validateFormValues(form, { ...values, [field.id]: "x".repeat(field.maxLength + 1) }))
            .toContainEqual(expect.objectContaining({ fieldId: field.id, code: "max_length" }));
        }
      }

      const copies = new MemoryCopies();
      let operationSequence = 0;
      const runtime = new SharedFormRuntime(copies, {
        submit: async input => ({ accepted: true, formId: input.formId, action: input.action, values: input.values }),
      }, () => "2026-11-14T12:00:00.000Z", () => "operation-" + (++operationSequence));
      const instanceId = "instance-" + form.id;
      let copy = await runtime.open(form, instanceId);
      for (const field of form.fields) {
        copy = await runtime.update(form, copy, field.id, values[field.id]);
      }
      const resumed = await runtime.open(form, instanceId);
      expect(resumed.values, form.id + " interrupted draft recovery").toEqual(values);
      const result = form.primaryAction === "save"
        ? await runtime.save(form, resumed)
        : await runtime.submit(form, resumed);
      expect(result).toMatchObject({ accepted: true, formId: form.id, action: form.primaryAction, values });
      expect(await copies.get(form.id, instanceId)).toMatchObject({
        formId: form.id, formVersion: form.version,
        status: form.primaryAction === "save" ? "saved" : "submitted",
      });
      expect(await runtime.listDrafts(form)).toEqual([]);
    }
  });
});


describe("all canonical forms: authoritative persistent draft conformance", () => {
  it("persists, reopens and completes every canonical form through the shared record repository", async () => {
    await browserDatabase.close();
    await browserDatabase.delete();
    await browserDatabase.open();
    try {
      for (const form of ALL_FORM_DEFINITIONS) {
        const timestamp = "2026-11-14T12:00:00.000Z";
        const values = Object.fromEntries(form.fields.map(field => [field.id, validValue(field)]));
        const firstRepository = new RecordFormWorkingCopyRepository(
          new DexieRecordRepository(browserDatabase), "web", () => timestamp,
        );
        let sequence = 0;
        const firstRuntime = new SharedFormRuntime(firstRepository, {
          submit: async command => ({ accepted: true, formId: command.formId, action: command.action }),
        }, () => timestamp, () => form.id + "-operation-" + (++sequence));
        const instanceId = "persistent-" + form.id;
        let copy = await firstRuntime.open(form, instanceId);
        for (const field of form.fields) {
          copy = await firstRuntime.update(form, copy, field.id, values[field.id]);
        }

        // A new repository/runtime instance models a fresh presentation process.
        const reopenedRepository = new RecordFormWorkingCopyRepository(
          new DexieRecordRepository(browserDatabase), "web", () => timestamp,
        );
        const reopenedRuntime = new SharedFormRuntime(reopenedRepository, {
          submit: async command => ({ accepted: true, formId: command.formId, action: command.action }),
        }, () => timestamp, () => form.id + "-reopened-operation");
        const resumed = await reopenedRuntime.open(form, instanceId);
        expect(resumed.values, form.id + " persistent draft").toEqual(values);
        expect(resumed.revision).toBe(copy.revision);

        const result = form.primaryAction === "save"
          ? await reopenedRuntime.save(form, resumed)
          : await reopenedRuntime.submit(form, resumed);
        expect(result).toMatchObject({ accepted: true, formId: form.id, action: form.primaryAction });
        expect(await reopenedRepository.get(form.id, instanceId)).toMatchObject({
          formId: form.id,
          formVersion: form.version,
          status: form.primaryAction === "save" ? "saved" : "submitted",
          values,
        });
        expect(await reopenedRuntime.listDrafts(form)).toEqual([]);
      }
    } finally {
      await browserDatabase.close();
      await browserDatabase.delete();
    }
  });
});
