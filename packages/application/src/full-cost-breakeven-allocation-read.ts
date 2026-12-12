import type { BusinessStartDateCostAllocationService } from "./business-start-date-cost-allocation-service";

type AllocationReportV1 = Awaited<ReturnType<BusinessStartDateCostAllocationService["getReport"]>>;

export type FullCostAllocationReadV1 = Readonly<{
  report: AllocationReportV1;
  emiFailure?: string;
  complianceFailure?: string;
  manualFailure?: string;
}>;

function readFailure(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

/** Reads EMI and Compliance independently while retaining their shared Business Start Date identity. */
export async function readFullCostAllocationV1(
  allocation: Pick<BusinessStartDateCostAllocationService, "getReport"> &
    Partial<Pick<BusinessStartDateCostAllocationService, "getEmiReport" | "getComplianceReport" | "getCombinedReport">>,
): Promise<FullCostAllocationReadV1> {
  if (allocation.getCombinedReport) {
    const report = await allocation.getCombinedReport();
    return { report, emiFailure: report.emiFailure, complianceFailure: report.complianceFailure, manualFailure: report.manualFailure };
  }
  if (!allocation.getEmiReport || !allocation.getComplianceReport) {
    const report = await allocation.getReport();
    return { report, emiFailure: report.emiFailure, complianceFailure: report.complianceFailure, manualFailure: report.manualFailure };
  }
  const [emiRead, complianceRead] = await Promise.allSettled([
    Promise.resolve().then(() => allocation.getEmiReport!()),
    Promise.resolve().then(() => allocation.getComplianceReport!()),
  ]);
  if (emiRead.status === "rejected" && complianceRead.status === "rejected") {
    throw new Error("both EMI and Compliance allocation reads failed: " +
      readFailure(emiRead.reason) + "; " + readFailure(complianceRead.reason));
  }
  const baseline = emiRead.status === "fulfilled" ? emiRead.value
    : complianceRead.status === "fulfilled" ? complianceRead.value : undefined;
  if (!baseline) throw new Error("both EMI and Compliance allocation reads failed");
  if (emiRead.status === "fulfilled" && complianceRead.status === "fulfilled" &&
      (emiRead.value.businessStartDate !== complianceRead.value.businessStartDate ||
       emiRead.value.businessSettingsSourceId !== complianceRead.value.businessSettingsSourceId ||
       emiRead.value.businessSettingsRevision !== complianceRead.value.businessSettingsRevision)) {
    throw new Error("full_cost_business_start_date_allocation_snapshot_mismatch");
  }
  return {
    report: {
      ...baseline,
      result: { ...baseline.result, sources: [
        ...(emiRead.status === "fulfilled" ? emiRead.value.result.sources : []),
        ...(complianceRead.status === "fulfilled" ? complianceRead.value.result.sources : []),
      ] },
    },
    emiFailure: emiRead.status === "rejected" ? readFailure(emiRead.reason) : undefined,
    complianceFailure: complianceRead.status === "rejected" ? readFailure(complianceRead.reason) : undefined,
    manualFailure: "combined manual pre-business source read is not configured",
  };
}
