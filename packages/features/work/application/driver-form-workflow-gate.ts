export type DriverFormWorkflowGateInput = Readonly<{
  cancellationFeesReady: boolean;
  completedTripFinancialsReady: boolean;
  pendingCancellationFees: number;
  pendingCompletedTripFinancials: number;
  cancellationFeeBusy: boolean;
  completedTripFinancialBusy: boolean;
  pendingDriverIntents: number;
  pendingBoundary: boolean;
}>;

/**
 * Fail closed while obligation reads are stale or incomplete. A driver must
 * close every required post-trip form before starting another action, ending
 * the shift, or rotating the operational day.
 */
export function isDriverWorkflowBlockedByForms(input: DriverFormWorkflowGateInput): boolean {
  return !input.cancellationFeesReady ||
    !input.completedTripFinancialsReady ||
    input.pendingCancellationFees > 0 ||
    input.pendingCompletedTripFinancials > 0 ||
    input.cancellationFeeBusy ||
    input.completedTripFinancialBusy ||
    input.pendingDriverIntents > 0 ||
    input.pendingBoundary;
}
