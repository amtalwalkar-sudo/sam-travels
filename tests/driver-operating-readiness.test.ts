import { describe, expect, it } from "vitest";
import { resolveDriverOperatingReadiness, resolveSingleOperatorPair } from "../apps/web/src/driver-operating-readiness";

const driver = (id: string, lifecycleState = "active") => ({ id, data: { lifecycleState } });
const vehicle = (id: string, lifecycleState = "active") => ({ id, data: { lifecycleState } });

describe("single-operator setup selection", () => {
  it.each([
    ["missing Driver", [], [vehicle("vehicle-1")], "operating_driver_missing"],
    ["ambiguous Drivers", [driver("driver-1"), driver("driver-2")], [vehicle("vehicle-1")], "operating_driver_ambiguous"],
    ["missing Vehicle", [driver("driver-1")], [], "operating_vehicle_missing"],
    ["ambiguous Vehicles", [driver("driver-1")], [vehicle("vehicle-1"), vehicle("vehicle-2")], "operating_vehicle_ambiguous"],
    ["inactive records", [driver("driver-1", "inactive")], [vehicle("vehicle-1", "inactive")], "operating_driver_missing"],
  ])("fails closed for %s", (_label, drivers, vehicles, reason) => {
    expect(resolveSingleOperatorPair(drivers, vehicles)).toEqual({ ready: false, reason });
  });

  it("selects the sole active Driver and Vehicle without requiring unrelated identity records", () => {
    expect(resolveSingleOperatorPair(
      [driver("inactive-driver", "inactive"), driver("driver-1")],
      [vehicle("inactive-vehicle", "inactive"), vehicle("vehicle-1")],
    )).toEqual({ ready: true, driver: driver("driver-1"), vehicle: vehicle("vehicle-1") });
  });
});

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
