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
 * close every required post-trip form before starting another trip. Manual End
 * Shift and automatic 04:00 rotation have their own contract-specific gates.
 */
export function isDriverWorkflowBlockedByForms(input: DriverFormWorkflowGateInput): boolean {
  return !input.cancellationFeesReady ||
    !input.completedTripFinancialsReady ||
    input.pendingCancellationFees > 0 ||
    input.pendingCompletedTripFinancials > 0 ||
    input.cancellationFeeBusy ||
    input.completedTripFinancialBusy ||
    input.pendingBoundary;
}

/**
 * End Shift follows the approved distinction: pending Fare may remain open,
 * but cancellation fees and stale/unavailable prerequisite reads may not. GPS
 * sidecar recovery is independent of the already-committed business event.
 */
export function isDriverShiftEndBlockedByForms(input: DriverFormWorkflowGateInput): boolean {
  return !input.cancellationFeesReady ||
    input.pendingCancellationFees > 0 ||
    input.cancellationFeeBusy ||
    input.pendingBoundary;
}
