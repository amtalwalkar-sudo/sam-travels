import { describe, expect, it } from "vitest";
import { isDriverWorkflowBlockedByForms, isDriverShiftEndBlockedByForms, type DriverFormWorkflowGateInput } from "../packages/features/work";

const ready: DriverFormWorkflowGateInput = {
  cancellationFeesReady: true,
  completedTripFinancialsReady: true,
  pendingCancellationFees: 0,
  pendingCompletedTripFinancials: 0,
  cancellationFeeBusy: false,
  completedTripFinancialBusy: false,
  pendingDriverIntents: 0,
  pendingBoundary: false,
};

describe("driver form-to-state workflow gate", () => {
  it("allows progression only after both obligation reads are current and all forms are closed", () => {
    expect(isDriverWorkflowBlockedByForms(ready)).toBe(false);
  });

  it.each([
    ["cancellation obligations are still loading", { cancellationFeesReady: false }],
    ["completed-ride obligations are still loading", { completedTripFinancialsReady: false }],
    ["a cancellation fee is pending", { pendingCancellationFees: 1 }],
    ["a completed-ride Fare form is pending", { pendingCompletedTripFinancials: 1 }],
    ["a cancellation fee is being submitted", { cancellationFeeBusy: true }],
    ["trip financials are being submitted", { completedTripFinancialBusy: true }],
    ["the 04:00 boundary requires odometer confirmation", { pendingBoundary: true }],
  ] as const)("blocks driver progression when %s", (_reason, patch) => {
    expect(isDriverWorkflowBlockedByForms({ ...ready, ...patch })).toBe(true);
  });

  it("keeps Fare and cancellation closeout independent: either outstanding form blocks progression", () => {
    expect(isDriverWorkflowBlockedByForms({ ...ready, pendingCompletedTripFinancials: 2 })).toBe(true);
    expect(isDriverWorkflowBlockedByForms({ ...ready, pendingCancellationFees: 2 })).toBe(true);
  });
});

describe("approved End Shift financial distinction", () => {
  it("allows manual End Shift with a pending completed-ride Fare", () => {
    expect(isDriverShiftEndBlockedByForms({ ...ready, pendingCompletedTripFinancials: 1 })).toBe(false);
  });

  it("allows End Shift while a committed driver event awaits GPS recovery", () => {
    expect(isDriverShiftEndBlockedByForms({ ...ready, pendingDriverIntents: 1 })).toBe(false);
  });

  it("blocks End Shift with a pending cancellation fee", () => {
    expect(isDriverShiftEndBlockedByForms({ ...ready, pendingCancellationFees: 1 })).toBe(true);
  });

  it("fails closed while cancellation prerequisites are unavailable or busy", () => {
    expect(isDriverShiftEndBlockedByForms({ ...ready, cancellationFeesReady: false })).toBe(true);
    expect(isDriverShiftEndBlockedByForms({ ...ready, cancellationFeeBusy: true })).toBe(true);
  });
});
