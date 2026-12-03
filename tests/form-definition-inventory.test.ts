import { describe, expect, it } from "vitest";
import { ALL_FORM_DEFINITIONS } from "../packages/application/src";
import { validateFormValues } from "../packages/application/src/shared-form-runtime";

describe("complete persisted form-definition inventory", () => {
  it("contains unique, versioned, feature-owned forms with one primary action", () => {
    const ids = ALL_FORM_DEFINITIONS.map((form) => form.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ALL_FORM_DEFINITIONS.length).toBe(19);

    for (const form of ALL_FORM_DEFINITIONS) {
      expect(form.id.trim().length).toBeGreaterThan(0);
      expect(Number.isSafeInteger(form.version)).toBe(true);
      expect(form.version).toBeGreaterThan(0);
      expect(form.owner.trim().length).toBeGreaterThan(0);
      expect(form.purpose.trim().length).toBeGreaterThan(0);
      expect(["save", "submit"]).toContain(form.primaryAction);
      expect(form.fields.length).toBeGreaterThan(0);
      const fieldIds = form.fields.map((field) => field.id);
      expect(new Set(fieldIds).size).toBe(fieldIds.length);
      for (const field of form.fields) {
        expect(field.id.trim().length).toBeGreaterThan(0);
        expect(field.label.trim().length).toBeGreaterThan(0);
        expect(["text", "number", "date", "select", "checkbox"]).toContain(field.type);
        if (field.type === "select") expect(field.options?.length).toBeGreaterThan(0);
      }
    }
  });

  it("exercises requiredness, type, option, date/time and length validation for every canonical field", () => {
    const invalidByType: Record<string, unknown> = {
      text: 123, number: "not-a-number", date: "2026-02-30", time: "25:60",
      select: "__invalid_option__", checkbox: "true",
    };
    const validByType = (field: (typeof ALL_FORM_DEFINITIONS)[number]["fields"][number]): unknown => {
      if (field.type === "text") return field.maxLength === 0 ? "" : "x";
      if (field.type === "number") return 0;
      if (field.type === "date") return "2026-11-10";
      if (field.type === "time") return "09:30";
      if (field.type === "select") return field.options?.[0];
      return false;
    };

    for (const form of ALL_FORM_DEFINITIONS) {
      const emptyIssues = validateFormValues(form, {});
      for (const field of form.fields) {
        const requiredIssue = emptyIssues.find(issue => issue.fieldId === field.id && issue.code === "required");
        expect(Boolean(requiredIssue), form.id + "." + field.id + " requiredness").toBe(field.required === true);
        const invalidIssue = validateFormValues(form, { [field.id]: invalidByType[field.type] }, false)
          .find(issue => issue.fieldId === field.id);
        const expectedCode = field.type === "date" ? "date" : field.type === "time" ? "time"
          : field.type === "select" ? "option" : "type";
        expect(invalidIssue?.code, form.id + "." + field.id + " invalid " + field.type).toBe(expectedCode);
        const validValue = validByType(field);
        if (validValue !== undefined) {
          const validIssue = validateFormValues(form, { [field.id]: validValue }, false)
            .find(issue => issue.fieldId === field.id);
          expect(validIssue, form.id + "." + field.id + " valid " + field.type).toBeUndefined();
        }
        if (field.type === "text" && field.maxLength !== undefined && field.maxLength > 0) {
          const longIssue = validateFormValues(form, { [field.id]: "x".repeat(field.maxLength + 1) }, false)
            .find(issue => issue.fieldId === field.id);
          expect(longIssue?.code, form.id + "." + field.id + " maximum length").toBe("max_length");
        }
      }
    }
  });

  it("includes the separate Performance and Work/Fuel form definitions", () => {
    expect(ALL_FORM_DEFINITIONS.map((form) => form.id)).toEqual(expect.arrayContaining([
      "admin.performance-driver-target",
      "admin.pre-business-cost",
      "work.fuel-entry",
      "work.trip-completed-financials",
      "work.trip-cancellation-fee",
    ]));
  });
});
