import { describe, expect, it } from "vitest";
import financial from "../contracts/trip-financial-facts-v1.json";
import {
  validateCancellationFeeSubmission,
  validateCompletedTripFinancialSubmission,
} from "../packages/application/src/driver-form-definitions";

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

  it("documents the same maximum safe paise amount used by JavaScript", () => {
    expect(Number.isSafeInteger(financial.maxSafeIntegerPaise)).toBe(true);
    expect(financial.maxSafeIntegerPaise).toBe(9_007_199_254_740_991);
  });
});
