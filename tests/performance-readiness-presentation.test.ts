import { describe, expect, it } from "vitest";
import type { BreakevenPeriodResultV1 } from "../packages/domain/src/full-cost-breakeven";
import { costReadinessLabel } from "../packages/features/performance/presentation/performance-screen-model";

type State = "available" | "incomplete" | "unavailable";
function fixture(status: State, reason?: string, availableCount = 0): BreakevenPeriodResultV1 {
  const componentKeys = [
    "fuel", "maintenance", "platform-fees", "paid-challans", "miscellaneous-expenses",
    "compliance", "emi", "confirmed-business-distance", "active-driving-days",
  ];
  const componentResults = Object.fromEntries(componentKeys.map((key, index) => [key, {
    componentId: key,
    status: index < availableCount ? "available" : status,
    ...(index >= availableCount && reason ? { reason } : {}),
  }]));
  const sharedPrerequisites = {
    businessStartDate: { componentId: "businessStartDate", status, ...(reason ? { reason } : {}) },
    vehicleIdentity: { componentId: "vehicleIdentity", status, ...(reason ? { reason } : {}) },
    confirmedBusinessDistance: { componentId: "confirmedBusinessDistance", status, ...(reason ? { reason } : {}) },
  };
  return { componentResults, sharedPrerequisites } as unknown as BreakevenPeriodResultV1;
}

describe("Performance cost-readiness presentation", () => {
  it("distinguishes all five driver-facing readiness states", () => {
    expect(costReadinessLabel(fixture("available"), "complete")).toBe("Fully calculated");
    expect(costReadinessLabel(fixture("unavailable", "Maintenance is not configured.", 2), "unavailable"))
      .toBe("Partially configured");
    expect(costReadinessLabel(fixture("incomplete"), "incomplete")).toBe("Calculation incomplete");
    expect(costReadinessLabel(fixture("unavailable", "The source read failed."), "unavailable"))
      .toBe("Source unavailable");
    expect(costReadinessLabel(fixture("unavailable", "Business Start Date is not configured."), "unavailable"))
      .toBe("Unconfigured");
  });
});
