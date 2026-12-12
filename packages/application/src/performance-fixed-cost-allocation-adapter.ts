import type { PerformanceDailyCostInputV1, PerformanceCompletenessV1 } from "../../domain/src/performance-calculation-v1";
import type { PerformancePreBusinessRecoveryDailyV1 } from "../../domain/src/performance-recovery-v1";
import type { BusinessStartDateCostAllocationService } from "./business-start-date-cost-allocation-service";
import type { CostAllocationSourceResultV1 } from "../../domain/src/business-start-date-cost-allocation";
import type { PerformanceEmiReadModel, PerformanceComplianceReadModel, PerformanceCompletenessReadModel, PerformanceManualPreBusinessCostReadModel } from "./performance-calculation-service";

const DAY_MS = 86_400_000;
function dayNumber(date: string): number {
  const value = Date.parse(date + "T00:00:00.000Z");
  if (!Number.isFinite(value) || new Date(value).toISOString().slice(0, 10) !== date) {
    throw new Error("performance_allocation_source_date_invalid");
  }
  return value / DAY_MS;
}
function blockedComplianceBases(sources: readonly CostAllocationSourceResultV1[]): Set<string> {
  return new Set(sources.filter(source => source.disposition === "overlap_review_required")
    .map(source => source.sourceId.endsWith(":overlap-withheld")
      ? source.sourceId.slice(0, -":overlap-withheld".length) : source.sourceId));
}
function canonicalDailyRows(
  source: CostAllocationSourceResultV1,
  from: string,
  to: string,
  kind: "emi" | "compliance" | "pre-business-manual-recovery",
  correctionRefs: readonly Readonly<{ sourceId: string; revision: number }>[] = [],
): readonly PerformanceDailyCostInputV1[] {
  return Object.freeze(source.daily.flatMap(row => {
    if (row.date < from || row.date > to) return [];
    if (row.sourceId !== source.sourceId || row.sourceVersion !== source.sourceVersion ||
        !Number.isSafeInteger(row.amountPaise) || row.amountPaise < 0) {
      throw new Error("performance_canonical_allocation_row_invalid");
    }
    const refs = new Map<string, Readonly<{ sourceId: string; revision: number; scheduleVersion?: number }>>();
    const sourceRef = Object.freeze({
      sourceId: row.sourceId, revision: row.sourceVersion,
      ...(row.scheduleVersion !== undefined ? { scheduleVersion: row.scheduleVersion } : {}),
    });
    refs.set(sourceRef.sourceId + "@" + sourceRef.revision + "@" + (sourceRef.scheduleVersion ?? ""), sourceRef);
    for (const ref of [...(row.sourceRefs ?? []), ...correctionRefs]) {
      refs.set(ref.sourceId + "@" + ref.revision + "@" + (ref.scheduleVersion ?? ""), Object.freeze({ ...ref }));
    }
    return [Object.freeze({
      date: row.date, kind, amountPaise: row.amountPaise, verified: true,
      sourceRefs: Object.freeze([...refs.values()]),
    })];
  }));
}

/**
 * Projects the canonical Business Start Date allocation rows into Performance.
 * Daily amounts are consumed verbatim; this adapter must not reconstruct or
 * re-spread an owning feature's allocation. Pre-business recovery eligibility
 * is based on the authoritative source date: EMI due date or Compliance
 * valid-from date. Pre-business portions are already included in the canonical
 * daily rows; no second recovery schedule is created here.
 */
export class PerformanceFixedCostAllocationAdapterV1
implements PerformanceEmiReadModel, PerformanceComplianceReadModel, PerformanceCompletenessReadModel, PerformanceManualPreBusinessCostReadModel {
  private complianceSnapshot?: ReturnType<BusinessStartDateCostAllocationService["getComplianceReport"]>;
  private emiSnapshot?: ReturnType<BusinessStartDateCostAllocationService["getEmiReport"]>;
  private combinedSnapshot?: ReturnType<BusinessStartDateCostAllocationService["getCombinedReport"]>;

  constructor(
    private readonly allocation: Pick<BusinessStartDateCostAllocationService, "getComplianceReport" | "getEmiReport"> &
      Partial<Pick<BusinessStartDateCostAllocationService, "getCombinedReport">>,
  ) {}

  async prepareSnapshot(from: string, _to: string): Promise<void> {
    if (this.allocation.getCombinedReport) {
      this.combinedSnapshot = this.allocation.getCombinedReport();
      const combined = await this.combinedSnapshot;
      if (combined.businessStartDate !== from || combined.result.businessStartDate !== from) {
        throw new Error("performance_allocation_snapshot_business_start_date_mismatch");
      }
      return;
    }
    // Legacy fallback retains independent component reads when no combined owner is supplied.
    this.complianceSnapshot = this.allocation.getComplianceReport();
    this.emiSnapshot = this.allocation.getEmiReport();
    const [compliance, emi] = await Promise.allSettled([this.complianceSnapshot, this.emiSnapshot]);
    if (compliance.status === "fulfilled" &&
        (compliance.value.businessStartDate !== from ||
         compliance.value.result.businessStartDate !== from)) {
      throw new Error("performance_allocation_snapshot_business_start_date_mismatch");
    }
    if (emi.status === "fulfilled" &&
        (emi.value.businessStartDate !== from || emi.value.result.businessStartDate !== from)) {
      throw new Error("performance_allocation_snapshot_business_start_date_mismatch");
    }
    if (compliance.status === "fulfilled" && emi.status === "fulfilled" &&
        compliance.value.businessSettingsRevision !== emi.value.businessSettingsRevision) {
      throw new Error("performance_allocation_snapshot_business_start_date_mismatch");
    }
  }

  releaseSnapshot(): void {
    this.complianceSnapshot = undefined;
    this.emiSnapshot = undefined;
    this.combinedSnapshot = undefined;
  }

  async getSnapshotIdentity(): Promise<string | undefined> {
    if (this.combinedSnapshot) {
      const report = await this.combinedSnapshot;
      return "business-settings:" + report.businessSettingsRevision + ":" + report.businessStartDate;
    }
    const [compliance, emi] = await Promise.allSettled([this.report("compliance"), this.report("emi")]);
    const available = [compliance, emi].flatMap(item =>
      item.status === "fulfilled" ? [item.value] : []);
    if (!available.length) return undefined;
    if (available.some(report => report.businessSettingsRevision !== available[0].businessSettingsRevision ||
        report.businessStartDate !== available[0].businessStartDate)) {
      throw new Error("performance_allocation_snapshot_business_start_date_mismatch");
    }
    return "business-settings:" + available[0].businessSettingsRevision + ":" + available[0].businessStartDate;
  }

  async getSourceSnapshotIdentity(): Promise<string> {
    if (this.combinedSnapshot) {
      const report = await this.combinedSnapshot;
      return "performance-combined-cost-sources:" + report.result.sources.map(source =>
        source.sourceId + "@" + source.sourceVersion + ":" + source.disposition + ":" +
        source.daily.map(row => row.date + "=" + row.amountPaise).join(",") + ":" +
        (source.sourceRefs ?? []).map(ref => ref.sourceId + "@" + ref.revision).sort().join(",")).sort().join("|") +
        ":failures:" + [report.emiFailure, report.complianceFailure, report.manualFailure].join("|");
    }
    const [compliance, emi] = await Promise.allSettled([this.report("compliance"), this.report("emi")]);
    const reports = [
      ...(compliance.status === "fulfilled" ? [{ kind: "compliance", report: compliance.value }] : []),
      ...(emi.status === "fulfilled" ? [{ kind: "emi", report: emi.value }] : []),
    ];
    if (!reports.length) return "performance-fixed-cost-sources:unavailable";
    const sources = reports.flatMap(({ kind, report }) => {
      const correctionRefs = kind === "compliance" ? report.sourceCorrectionRefs ?? [] : [];
      return report.result.sources.map(source => {
        const baseId = source.sourceId.replace(/:allocated$/, "");
        const refs = correctionRefs.find(item => item.sourceId === baseId)?.refs ?? [];
        return source.sourceId + "@" + source.sourceVersion + ":" + source.disposition + ":" +
          source.daily.map(row => row.date + "=" + row.amountPaise).join(",") + ":" +
          refs.map(ref => ref.sourceId + "@" + ref.revision).sort().join(",");
      });
    }).sort();
    return "performance-fixed-cost-sources:" + sources.join("|");
  }

  private async report(kind: "compliance" | "emi") {
    if (this.combinedSnapshot) return this.combinedSnapshot;
    const pending = kind === "compliance" ? this.complianceSnapshot : this.emiSnapshot;
    return pending ?? (kind === "compliance"
      ? this.allocation.getComplianceReport()
      : this.allocation.getEmiReport());
  }

  async listDailyEmiAllocations(from: string, to: string): Promise<readonly PerformanceDailyCostInputV1[]> {
    const report = await this.report("emi");
    return Object.freeze(report.result.sources.flatMap(source => {
      if (source.sourceKind !== "emi" || source.disposition !== "allocated") return [];
      return canonicalDailyRows(source, from, to, "emi");
    }));
  }

  async listDailyComplianceAllocations(from: string, to: string): Promise<readonly PerformanceDailyCostInputV1[]> {
    const report = await this.report("compliance");
    const blocked = blockedComplianceBases(report.result.sources);
    const correctionRefs = report.sourceCorrectionRefs ?? [];
    return Object.freeze(report.result.sources.flatMap(source => {
      if (source.sourceKind !== "compliance" || source.disposition !== "allocated" ||
          blocked.has(source.sourceId.replace(/:allocated$/, ""))) return [];
      const baseId = source.sourceId.replace(/:allocated$/, "");
      const refs = correctionRefs.find(item => item.sourceId === baseId)?.refs ?? [];
      return canonicalDailyRows(source, from, to, "compliance", refs);
    }));
  }

  async listDailyManualRecovery(from: string): Promise<readonly PerformancePreBusinessRecoveryDailyV1[]> {
    const report = await this.report("emi");
    return Object.freeze(report.result.sources.filter(source =>
      source.sourceKind === "manual" && source.disposition === "allocated").flatMap(source =>
      source.daily.filter(row => row.date >= from).map(row => Object.freeze({
        date: row.date, amountPaise: row.amountPaise, sourceId: source.sourceId,
        revision: source.sourceVersion, origin: "manual" as const,
        note: source.sourcePeriod?.label ?? source.sourceId,
        ...(row.scheduleVersion !== undefined ? { scheduleVersion: row.scheduleVersion } : {}),
        sourceRefs: row.sourceRefs ?? source.sourceRefs ?? Object.freeze([{ sourceId: source.sourceId, revision: source.sourceVersion }]),
      }))));
  }

  async getCompleteness(_from: string, _to: string): Promise<readonly PerformanceCompletenessV1[]> {
    const [complianceRead, emiRead] = await Promise.allSettled([
      this.report("compliance"), this.report("emi"),
    ]);
    const unavailable: PerformanceCompletenessV1[] = [];
    if (!this.allocation.getCombinedReport) unavailable.push(Object.freeze({
      source: "manual-pre-business-costs", status: "unavailable",
      detail: "The combined manual pre-business source read is not configured.",
    }));
    if (complianceRead.status === "rejected") unavailable.push(Object.freeze({
      source: "compliance",
      status: "unavailable",
      detail: "Compliance allocation could not be read: " +
        (complianceRead.reason instanceof Error ? complianceRead.reason.message : String(complianceRead.reason)),
    }));
    if (emiRead.status === "rejected") unavailable.push(Object.freeze({
      source: "emi",
      status: "unavailable",
      detail: "EMI allocation could not be read: " +
        (emiRead.reason instanceof Error ? emiRead.reason.message : String(emiRead.reason)),
    }));
    const compliance = complianceRead.status === "fulfilled" ? complianceRead.value : undefined;
    if (compliance?.emiFailure) unavailable.push(Object.freeze({
      source: "emi", status: "unavailable", detail: "EMI allocation could not be read: " + compliance.emiFailure,
    }));
    if (compliance?.complianceFailure) unavailable.push(Object.freeze({
      source: "compliance", status: "unavailable", detail: "Compliance allocation could not be read: " + compliance.complianceFailure,
    }));
    if (compliance?.manualFailure) unavailable.push(Object.freeze({
      source: "manual-pre-business-costs", status: "unavailable",
      detail: "Manual pre-business cost read failed: " + compliance.manualFailure,
    }));
    const emi = emiRead.status === "fulfilled" ? emiRead.value : undefined;
    const allSources = [
      ...(compliance?.result.sources ?? []), ...(emi?.result.sources ?? []),
    ];
    const blocked = allSources.filter(source => source.disposition === "overlap_review_required");
    const manualReview = allSources.filter(source => source.sourceKind === "manual" && source.disposition === "source_review_required");
    const missingPeriod = allSources.filter(source =>
      (source.sourceKind === "compliance" || source.sourceKind === "emi" || source.sourceKind === "manual") &&
      source.disposition === "allocated" && !source.sourcePeriod);
    const incompleteDaily = allSources.filter(source => {
      if ((source.sourceKind !== "compliance" && source.sourceKind !== "emi" && source.sourceKind !== "manual") ||
          source.disposition !== "allocated" || !source.eligibleFrom || !source.eligibleTo) return false;
      const expectedDays = dayNumber(source.eligibleTo) - dayNumber(source.eligibleFrom) + 1;
      const dates = source.daily.map(row => row.date);
      return expectedDays <= 0 || dates.length !== expectedDays ||
        dates[0] !== source.eligibleFrom || dates[dates.length - 1] !== source.eligibleTo ||
        dates.some((date, index) => index > 0 && dayNumber(date) !== dayNumber(dates[index - 1]) + 1);
    });
    const historicalWithoutEligibleDays = allSources.filter(source =>
      (source.sourceKind === "compliance" || source.sourceKind === "emi") &&
      source.disposition === "pre_business_historical");
    const outcomes: PerformanceCompletenessV1[] = [...unavailable];
    if (blocked.length || missingPeriod.length || incompleteDaily.length || historicalWithoutEligibleDays.length) {
      outcomes.push(Object.freeze({
        source: "finance-and-compliance-allocation",
        status: "review-required" as const,
        detail: [
          ...blocked.map(source => source.sourceId + " has unresolved overlap"),
          ...missingPeriod.map(source => source.sourceId + " lacks its original validity window"),
          ...incompleteDaily.map(source => source.sourceId + " has incomplete daily allocation rows"),
          ...historicalWithoutEligibleDays.map(source => source.sourceId + " ended before the Business Start Date and has no eligible allocation days"),
        ].sort().join("; "),
      }));
    }
    if (manualReview.length) outcomes.push(Object.freeze({ source: "manual-pre-business-costs", status: "review-required" as const,
      detail: manualReview.map(source => source.reviewReason ?? source.sourceId + " requires effective-date review").join("; ") }));
    if (compliance && !unavailable.some(item => item.source === "compliance") &&
        !outcomes.some(item => item.source === "finance-and-compliance-allocation")) {
      outcomes.push(Object.freeze({ source: "compliance", status: "complete" as const }));
    }
    if (emi && !unavailable.some(item => item.source === "emi") &&
        !outcomes.some(item => item.source === "finance-and-compliance-allocation")) {
      outcomes.push(Object.freeze({ source: "emi", status: "complete" as const }));
    }
    return Object.freeze(outcomes);
  }
}
