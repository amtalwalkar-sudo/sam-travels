import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DriverWorkflowPanel, type DriverWorkflowWorkspace } from "../packages/features/work";

function renderWorkPanel(overrides: Partial<DriverWorkflowWorkspace> = {}) {
  const workspace = {
    driver: {
      state: "shift_active",
      revision: 4,
      lastConfirmedOdometerKm: 45000,
      shiftStartOdometerKm: 45000,
      shiftContext: { driverId: "driver-wp07", vehicleId: "vehicle-wp07" },
    },
    pending: [],
    gpsEvidencePending: 0,
    gpsEvidenceFailed: 0,
    gpsEvidenceFailures: [],
    pendingBlocksWorkflow: false,
    pendingBlocksShiftEnd: false,
    pendingBoundary: false,
    driverBusy: false,
    driverMessage: "Online",
    shiftOn: true,
    hasWorkDriverSelection: true,
    odometerDrafts: { shiftStart: "", shiftEnd: "", boundary: "" },
    odometerDraftsReady: true,
    pendingCancellationFees: [],
    cancellationFeeDrafts: {},
    cancellationFeeBusy: false,
    pendingCompletedTripFinancials: [],
    completedTripFinancialDrafts: {},
    completedTripFinancialBusy: false,
    completedTripFinancialSummaries: {},
    actions: {
      retry: vi.fn(async () => {}),
      dispatch: vi.fn(async () => true),
      updateOdometerDraft: vi.fn(async () => {}),
      updateCancellationFeeDraft: vi.fn(async () => {}),
      submitCancellationFee: vi.fn(async () => {}),
      updateCompletedTripFinancialDraft: vi.fn(async () => {}),
      submitCompletedTripFinancials: vi.fn(async () => {}),
    },
    ...overrides,
  } as unknown as DriverWorkflowWorkspace;
  return renderToStaticMarkup(createElement(DriverWorkflowPanel, { workspace }));
}

describe("WP-07 rendered manual End Shift acceptance", () => {
  it("keeps End shift enabled and the Fare obligation visible while completed-ride Fare is pending", () => {
    const markup = renderWorkPanel({
      pendingCompletedTripFinancials: [
        { id: "work:trip-financial-obligation:wp07-trip", data: { tripId: "wp07-trip" } },
      ],
      pendingBlocksWorkflow: true,
      pendingBlocksShiftEnd: false,
    });

    const endShiftButton = markup.match(/<button class="secondary-action"[^>]*>End shift<\/button>/);
    expect(endShiftButton).not.toBeNull();
    expect(endShiftButton?.[0]).not.toContain("disabled");
    expect(markup).toContain("Fare and trip financials required");
    expect(markup).toContain("wp07-trip");
  });


  it("renders the durable shift-end odometer draft instead of resetting it on projection refresh", () => {
    const markup = renderWorkPanel({
      odometerDrafts: { shiftStart: "", shiftEnd: "45125", boundary: "" },
    });
    expect(markup).toContain('value="45125"');
    expect(markup).toContain("Business kilometres: 125 km");
  });

  it("keeps shift actions blocked until the durable odometer working copy is restored", () => {
    const markup = renderWorkPanel({ odometerDraftsReady: false });
    const endShiftButton = markup.match(/<button class="secondary-action"[^>]*>End shift<\/button>/);
    expect(endShiftButton?.[0]).toContain("disabled");
  });

  it("keeps End shift blocked while a Cancellation Fee remains pending", () => {
    const markup = renderWorkPanel({
      pendingCancellationFees: [
        { id: "work:trip-financial-obligation:wp07-cancelled", data: { tripId: "wp07-cancelled" } },
      ],
      pendingBlocksShiftEnd: true,
    });

    const endShiftButton = markup.match(/<button class="secondary-action"[^>]*>End shift<\/button>/);
    expect(endShiftButton).not.toBeNull();
    expect(endShiftButton?.[0]).toContain("disabled");
    expect(markup).toContain("Cancellation fee required");
    expect(markup).toContain("Save the fee for each cancelled trip before starting another Work action or ending the shift.");
  });

  it("does not let a pending Fare hide a separate pending Cancellation Fee blocker", () => {
    const markup = renderWorkPanel({
      pendingCompletedTripFinancials: [
        { id: "work:trip-financial-obligation:wp07-trip", data: { tripId: "wp07-trip" } },
      ],
      pendingCancellationFees: [
        { id: "work:trip-financial-obligation:wp07-cancelled", data: { tripId: "wp07-cancelled" } },
      ],
      pendingBlocksWorkflow: true,
      pendingBlocksShiftEnd: true,
    });

    const endShiftButton = markup.match(/<button class="secondary-action"[^>]*>End shift<\/button>/);
    expect(endShiftButton?.[0]).toContain("disabled");
    expect(markup).toContain("Fare and trip financials required");
    expect(markup).toContain("Cancellation fee required");
  });
});
