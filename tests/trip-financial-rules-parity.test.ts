import { describe, expect, it } from "vitest";
import financial from "../contracts/trip-financial-facts-v1.json";
import {
  validateCancellationFeeSubmission,
  validateCompletedTripFinancialSubmission,
} from "../packages/application/src/driver-form-definitions";
import { parseTripFinancialRupeesToPaise } from "../packages/application/src/trip-financial-service";

describe("shared trip financial facts v1 conformance", () => {
  it("validates completed fare, toll and parking values against the shared fixture", () => {
    for (const row of financial.completedFinancialCases) {
      expect(
        validateCompletedTripFinancialSubmission({ tripId: "trip-fixture-1", ...row.values }).length === 0,
        row.id,
      ).toBe(row.valid);
    }
  });

  it("validates cancellation fees against the shared safe-integer paise boundary", () => {
    for (const row of financial.cancellationFeeCases) {
      expect(
        validateCancellationFeeSubmission({
          tripId: "trip-fixture-1",
          cancellationFeePaise: row.feePaise,
        }).length === 0,
        row.id,
      ).toBe(row.valid);
    }
  });

  it("uses one canonical rupee parser for both cancellation and completed-trip forms", () => {
    expect(parseTripFinancialRupeesToPaise("0")).toBe(0);
    expect(parseTripFinancialRupeesToPaise("12.3")).toBe(1230);
    expect(parseTripFinancialRupeesToPaise("12.34")).toBe(1234);
    expect(parseTripFinancialRupeesToPaise("90071992547409.91")).toBe(financial.maxSafeIntegerPaise);
    for (const value of ["", "-1", "+1", ".50", "1.", "1.234", "1e2", " 1", "90071992547409.92"]) {
      expect(parseTripFinancialRupeesToPaise(value), value).toBeNull();
    }
  });

  it("documents the same maximum safe paise amount used by JavaScript", () => {
    expect(Number.isSafeInteger(financial.maxSafeIntegerPaise)).toBe(true);
    expect(financial.maxSafeIntegerPaise).toBe(9_007_199_254_740_991);
  });
});
