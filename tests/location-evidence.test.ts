import { describe, expect, it } from "vitest";
import {
  createPendingLocationEvidence,
  DRIVER_EVENT_LOCATION_EVIDENCE_POLICY_V2,
  validateLocationEvidence,
  verifyLocationEvidence,
} from "../packages/domain/src/location-evidence";
import type { GpsFix } from "../packages/core/src/types";

const transitionAt = "2026-12-08T10:00:00.000Z";
const transitionMs = Date.parse(transitionAt);
const fix: GpsFix = {
  latitude: 19.076,
  longitude: 72.8777,
  horizontalAccuracyM: 50,
  fixAt: transitionAt,
  provider: "test",
};

describe("shared location evidence policy", () => {
  it("accepts Driver-event fixes at the 50 metre and 120 second limits", () => {
    expect(validateLocationEvidence({
      ...fix, fixAt: new Date(transitionMs + 120_000).toISOString(),
    }, transitionAt, transitionMs + 120_000)).toEqual({ accepted: true });
  });

  it("rejects inaccurate fixes and fixes outside the original event window", () => {
    expect(validateLocationEvidence({ ...fix, horizontalAccuracyM: 50.1 }, transitionAt, transitionMs))
      .toMatchObject({ accepted: false, reason: "accuracy_exceeds_50m" });
    expect(validateLocationEvidence({
      ...fix, fixAt: new Date(transitionMs + 120_001).toISOString(),
    }, transitionAt, transitionMs + 120_001))
      .toMatchObject({ accepted: false, reason: "fix_outside_120s_window" });
  });

  it("rejects a cached timestamp if acquisition happens after the Driver-event window", () => {
    expect(validateLocationEvidence(fix, transitionAt, transitionMs + 120_001))
      .toMatchObject({ accepted: false, reason: "fix_outside_120s_window" });
  });

  it("retains the separate 30-second Fuel purchase evidence rule", () => {
    expect(validateLocationEvidence({ ...fix, fixAt: new Date(transitionMs + 30_000).toISOString() }, transitionAt, transitionMs + 30_000, "fuel_entry"))
      .toEqual({ accepted: true });
    expect(validateLocationEvidence({ ...fix, fixAt: new Date(transitionMs + 30_001).toISOString() }, transitionAt, transitionMs + 30_001, "fuel_entry"))
      .toMatchObject({ accepted: false, reason: "fix_outside_30s_window" });
  });

  it("rejects future timestamps, invalid coordinates and missing provider identity", () => {
    expect(validateLocationEvidence({
      ...fix, fixAt: new Date(transitionMs + 1).toISOString(),
    }, transitionAt, transitionMs)).toMatchObject({ accepted: false, reason: "fix_from_future" });
    expect(validateLocationEvidence({ ...fix, latitude: 91 }, transitionAt, transitionMs))
      .toMatchObject({ accepted: false, reason: "invalid_coordinates" });
    expect(validateLocationEvidence({ ...fix, provider: "" }, transitionAt, transitionMs))
      .toMatchObject({ accepted: false, reason: "invalid_provider" });
  });

  it("initializes the durable Driver acquisition budget without adding it to Fuel evidence", () => {
    const driver = createPendingLocationEvidence("driver_event", "event-budget-1", transitionAt, transitionAt);
    const fuel = createPendingLocationEvidence("fuel_entry", "fuel-budget-1", transitionAt, transitionAt);
    expect(driver).toMatchObject({ policyVersion: "gps-event-fix-v2", attemptCount: 0 });
    expect(fuel).toMatchObject({ policyVersion: "location-evidence.v1" });
    expect(fuel).not.toHaveProperty("attemptCount");
  });

  it("keeps evidence pending until a valid event-bound fix is verified", () => {
    const pending = createPendingLocationEvidence("driver_event", "event-1", transitionAt, transitionAt);
    expect(pending).toMatchObject({ status: "pending", subjectId: "event-1", transitionAt, policyVersion: DRIVER_EVENT_LOCATION_EVIDENCE_POLICY_V2.version });
    expect("gps" in pending).toBe(false);
    expect(verifyLocationEvidence(pending, fix, transitionAt)).toMatchObject({ status: "verified", gps: fix });
  });
});
