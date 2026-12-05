import { describe, expect, it } from "vitest";
import {
  CALCULATION_DEPENDENCY_GRAPH_V1,
  affectedCalculationComponentsV1,
  assertCalculationComponentResultV1,
  validateCalculationDependencyGraphV1,
} from "../packages/domain/src/calculation-readiness-v1";

describe("calculation readiness contract v1", () => {
  it("validates the declared dependency graph and rejects cycles or unknown references", () => {
    expect(() => validateCalculationDependencyGraphV1()).not.toThrow();
    expect(() => validateCalculationDependencyGraphV1([
      { id: "a", sourceDependencies: [], calculationDependencies: ["b"] },
      { id: "b", sourceDependencies: [], calculationDependencies: ["a"] },
    ])).toThrow("calculation_dependency_cycle");
    expect(() => validateCalculationDependencyGraphV1([
      { id: "a", sourceDependencies: [], calculationDependencies: ["missing"] },
    ])).toThrow("calculation_dependency_reference_invalid");
    expect(CALCULATION_DEPENDENCY_GRAPH_V1.length).toBeGreaterThan(10);
  });

  it("preserves verified zero as available and rejects withheld values", () => {
    expect(assertCalculationComponentResultV1({
      componentId: "paid-challans",
      status: "available",
      value: 0,
      currency: "INR",
      provenance: [],
    }).value).toBe(0);
    expect(() => assertCalculationComponentResultV1({
      componentId: "fuel",
      status: "building",
      value: 0,
      reason: "A qualifying full-tank interval is still being established.",
      provenance: [],
    })).toThrow("calculation_withheld_value_forbidden");
  });

  it("requires explicit reasons and valid provenance for withheld or available results", () => {
    expect(() => assertCalculationComponentResultV1({
      componentId: "fuel", status: "building", provenance: [],
    })).toThrow("calculation_withheld_reason_missing");
    expect(() => assertCalculationComponentResultV1({
      componentId: "revenue", status: "available", value: 0,
      provenance: [{ sourceId: "trip:1", revision: 0 }],
    })).toThrow("calculation_provenance_invalid");
  });

  it("invalidates only true downstream consumers of a changed source", () => {
    const fuelAffected = affectedCalculationComponentsV1(["fuel-rate-history"]);
    expect(fuelAffected).toEqual([
      "driver-target-achievement",
      "driver-target-threshold",
      "fuel",
      "full-cost-breakeven",
      "full-costs",
      "operating-breakeven",
      "operating-costs",
      "profit-loss",
    ]);
    expect(fuelAffected).not.toContain("revenue");
    expect(fuelAffected).not.toContain("compliance");
    expect(fuelAffected).not.toContain("maintenance");
  });

  it("propagates submitted trip financial changes to revenue and active-day consumers only", () => {
    const affected = affectedCalculationComponentsV1(["submitted-trip-financials"]);
    expect(affected).toContain("revenue");
    expect(affected).toContain("active-driving-days");
    expect(affected).toContain("operating-breakeven");
    expect(affected).toContain("full-cost-breakeven");
    expect(affected).toContain("driver-target-achievement");
    expect(affected).not.toContain("maintenance");
    expect(affected).not.toContain("emi");
  });

  it("does not couple Maintenance to Fuel rate readiness", () => {
    expect(affectedCalculationComponentsV1(["fuel-rate-history"])).not.toContain("maintenance");
    expect(affectedCalculationComponentsV1(["maintenance-rate-history"])).not.toContain("fuel");
  });
});
