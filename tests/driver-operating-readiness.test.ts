import { describe, expect, it } from "vitest";
import { resolveDriverOperatingReadiness } from "../apps/web/src/driver-operating-readiness";

describe("driver operating readiness", () => {
  it("reports ready only after the authoritative configuration resolver succeeds", async () => {
    await expect(resolveDriverOperatingReadiness(async () => ({ driverId: "driver-1", vehicleId: "vehicle-1" })))
      .resolves.toEqual({ ready: true });
  });

  it.each([
    "operating_driver_missing",
    "operating_driver_ambiguous",
    "operating_vehicle_missing",
    "operating_vehicle_ambiguous",
    "operating_assignment_missing",
    "operating_assignment_pair_mismatch",
  ])("preserves the actionable fail-closed reason %s", async reason => {
    await expect(resolveDriverOperatingReadiness(async () => { throw new Error(reason); }))
      .resolves.toEqual({ ready: false, reason });
  });

  it("uses a stable reason for non-Error failures", async () => {
    await expect(resolveDriverOperatingReadiness(async () => { throw "unavailable"; }))
      .resolves.toEqual({ ready: false, reason: "operating_configuration_unavailable" });
  });
});
