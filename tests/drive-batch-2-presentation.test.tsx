import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DriverWorkflowPanel, DriveShiftDutyControl, type DriverWorkflowWorkspace } from "../packages/features/work";

function renderState(state: "idle" | "shift_active" | "going_to_pickup" | "trip_active") {
  const shiftOn = state !== "idle";
  const workspace = {
    driver: {
      schemaVersion: 1, revision: 3, state,
      shiftContext: { schemaVersion: 1, driverId: "driver-1", assignmentId: "assignment-1", vehicleId: "vehicle-1" },
      shiftStartOdometerKm: 1200, lastConfirmedOdometerKm: 1250,
    },
    pending: [], pendingBlocksWorkflow: false, pendingBoundary: false,
    driverBusy: false, driverMessage: "Recorded securely on this device", shiftOn,
    hasWorkDriverSelection: true, pendingCancellationFees: [], cancellationFeeDrafts: {},
    cancellationFeeBusy: false, pendingCompletedTripFinancials: [],
    completedTripFinancialDrafts: {}, completedTripFinancialBusy: false,
    completedTripFinancialSummaries: {},
    actions: {
      retry: vi.fn(async () => undefined),
      dispatch: vi.fn(async () => undefined),
      updateCancellationFeeDraft: vi.fn(async () => undefined),
      submitCancellationFee: vi.fn(async () => undefined),
      updateCompletedTripFinancialDraft: vi.fn(async () => undefined),
      submitCompletedTripFinancials: vi.fn(async () => undefined),
    },
  } as unknown as DriverWorkflowWorkspace;
  return renderToStaticMarkup(createElement("div", null,
    createElement(DriveShiftDutyControl, { workspace }),
    createElement(DriverWorkflowPanel, { workspace }),
  ));
}

describe("Batch 2 Drive thumb-zone controls", () => {
  it("shows the Online/Offline duty toggle in the Drive header", () => {
    expect(renderState("idle")).toContain("Go Online");
    expect(renderState("shift_active")).toContain("Online · Go Offline");
  });

  it("pins Going to Pickup above the four-tab navigation without showing Cancel Ride", () => {
    const markup = renderState("shift_active");
    expect(markup).toContain('class="driver-trip-dock"');
    expect(markup).toContain("Going to pickup");
    expect(markup).toContain("Confirm Going to pickup");
    expect(markup).not.toContain("Cancel Ride");
  });

  it("stacks Cancel Ride above Start Trip while going to pickup", () => {
    const markup = renderState("going_to_pickup");
    expect(markup).toContain('class="driver-trip-dock"');
    expect(markup).toContain("Cancel Ride");
    expect(markup).toContain("Start trip");
  });

  it("keeps Cancel Ride available in trip and exposes End Trip as the primary action", () => {
    const markup = renderState("trip_active");
    expect(markup).toContain("Cancel Ride");
    expect(markup).toContain("End trip");
  });

  it("does not render a trip dock while Offline", () => {
    expect(renderState("idle")).not.toContain('class="driver-trip-dock"');
  });
});
