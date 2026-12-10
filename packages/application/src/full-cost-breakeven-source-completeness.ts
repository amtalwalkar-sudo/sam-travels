import type { BreakevenCompletenessV1 } from "../../domain/src/full-cost-breakeven";

/** Converts settled read outcomes into the exact component readiness dependencies. */
export function buildFullCostSourceCompletenessV1(input: {
  emiFailure?: string;
  complianceFailure?: string;
  manualFailure?: string;
  expenseReadFailure?: string;
  correctionFailuresByExpenseKind: ReadonlyMap<string, readonly string[]>;
  tripReadFailure?: string;
  historicalBackfillReadFailure?: string;
  fuelReadFailures: readonly Readonly<{ source: string; reason: string }>[];
  fuelCorrectionFailures: readonly string[];
}): BreakevenCompletenessV1[] {
  const correctionState = (source: string, kind: string): BreakevenCompletenessV1 => {
    const failures = input.correctionFailuresByExpenseKind.get(kind);
    return {
      source,
      status: failures?.length ? "unavailable" : "complete",
      ...(failures?.length ? { detail: kind + " correction-reference read failed: " + failures.join("; ") } : {}),
    };
  };
  return [
    { source: "emi-allocation", status: input.emiFailure ? "unavailable" : "complete",
      ...(input.emiFailure ? { detail: "EMI allocation source read failed: " + input.emiFailure } : {}) },
    { source: "compliance-allocation", status: input.complianceFailure ? "unavailable" : "complete",
      ...(input.complianceFailure ? { detail: "Compliance allocation source read failed: " + input.complianceFailure } : {}) },
    { source: "manual-pre-business-costs", status: input.manualFailure ? "unavailable" : "complete",
      ...(input.manualFailure ? { detail: "Manual pre-business cost source read failed: " + input.manualFailure } : {}) },
    { source: "business-expenses", status: input.expenseReadFailure ? "unavailable" : "complete",
      ...(input.expenseReadFailure ? { detail: "Business expense source read failed: " + input.expenseReadFailure } : {}) },
    correctionState("platform-fee-corrections", "platform_fee"),
    correctionState("traffic-challan-corrections", "traffic_challan"),
    correctionState("miscellaneous-expense-corrections", "miscellaneous"),
    { source: "trip-financials", status: input.tripReadFailure ? "unavailable" : "complete",
      ...(input.tripReadFailure ? { detail: "Trip financial source read failed: " + input.tripReadFailure } : {}) },
    { source: "historical-trip-backfills", status: input.historicalBackfillReadFailure ? "unavailable" : "complete",
      ...(input.historicalBackfillReadFailure ? { detail: "Historical trip backfill source read failed: " + input.historicalBackfillReadFailure } : {}) },
    { source: "fuel-rate-history",
      status: input.fuelReadFailures.length > 0 || input.fuelCorrectionFailures.length > 0 ? "unavailable" : "complete",
      ...((input.fuelReadFailures.length > 0 || input.fuelCorrectionFailures.length > 0) ? {
        detail: [
          ...input.fuelReadFailures.map(read => read.source + " read failed: " + read.reason),
          ...input.fuelCorrectionFailures,
        ].join("; "),
      } : {}) },
    { source: "maintenance-accruals", status: "complete" },
  ];
}
