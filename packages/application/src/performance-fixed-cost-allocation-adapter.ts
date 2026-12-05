import type { PerformanceDailyCostInputV1, PerformanceCompletenessV1 } from "../../domain/src/performance-calculation-v1";
import type { BusinessStartDateCostAllocationService } from "./business-start-date-cost-allocation-service";
import type { CostAllocationSourceResultV1 } from "../../domain/src/business-start-date-cost-allocation";
import type { PerformanceEmiReadModel, PerformanceComplianceReadModel, PerformanceCompletenessReadModel } from "./performance-calculation-service";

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
  kind: "emi" | "compliance",
  correctionRefs: readonly Readonly<{ sourceId: string; revision: number }>[] = [],
): readonly PerformanceDailyCostInputV1[] {
  return Object.freeze(source.daily.flatMap(row => {
    if (row.date < from || row.date > to) return [];
    if (row.sourceId !== source.sourceId || row.sourceVersion !== source.sourceVersion ||
        !Number.isSafeInteger(row.amountPaise) || row.amountPaise < 0) {
      throw new Error("performance_canonical_allocation_row_invalid");
    }
    return [Object.freeze({
      date: row.date, kind, amountPaise: row.amountPaise, verified: true,
      sourceRefs: Object.freeze([
        Object.freeze({
          sourceId: row.sourceId, revision: row.sourceVersion,
          ...(row.scheduleVersion !== undefined ? { scheduleVersion: row.scheduleVersion } : {}),
        }),
        ...correctionRefs.map(ref => Object.freeze({ ...ref })),
      ]),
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
implements PerformanceEmiReadModel, PerformanceComplianceReadModel, PerformanceCompletenessReadModel {
  private complianceSnapshot?: ReturnType<BusinessStartDateCostAllocationService["getComplianceReport"]>;
  private emiSnapshot?: ReturnType<BusinessStartDateCostAllocationService["getEmiReport"]>;

  constructor(
    private readonly allocation: Pick<BusinessStartDateCostAllocationService, "getComplianceReport" | "getEmiReport">,
  ) {}

  async prepareSnapshot(from: string, _to: string): Promise<void> {
    // Capture each independently owned report. A failed Compliance read must
    // not prevent EMI from retaining its own snapshot, and vice versa.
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
    if (compliance.status === "rejected" && emi.status === "rejected") {
      throw new Error("performance_allocation_sources_unavailable");
    }
  }

  releaseSnapshot(): void {
    this.complianceSnapshot = undefined;
    this.emiSnapshot = undefined;
  }

  async getSnapshotIdentity(): Promise<string> {
    const [compliance, emi] = await Promise.allSettled([this.report("compliance"), this.report("emi")]);
    const available = [compliance, emi].filter(
      (item): item is PromiseFulfilledResult<Awaited<ReturnType<typeof this.report>>> =>
        item.status === "fulfilled",
    ).map(item => item.value);
    if (!available.length) throw new Error("performance_allocation_sources_unavailable");
    if (available.some(report => report.businessSettingsRevision !== available[0].businessSettingsRevision ||
        report.businessStartDate !== available[0].businessStartDate)) {
      throw new Error("performance_allocation_snapshot_business_start_date_mismatch");
    }
    return "business-settings:" + available[0].businessSettingsRevision + ":" + available[0].businessStartDate;
  }

  async getSourceSnapshotIdentity(): Promise<string> {
    const [compliance, emi] = await Promise.allSettled([this.report("compliance"), this.report("emi")]);
    const reports = [
      ...(compliance.status === "fulfilled" ? [{ kind: "compliance", report: compliance.value }] : []),
      ...(emi.status === "fulfilled" ? [{ kind: "emi", report: emi.value }] : []),
    ];
    if (!reports.length) throw new Error("performance_allocation_sources_unavailable");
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

  async getCompleteness(_from: string, _to: string): Promise<readonly PerformanceCompletenessV1[]> {
    const [complianceRead, emiRead] = await Promise.allSettled([
      this.report("compliance"), this.report("emi"),
    ]);
    const unavailable: PerformanceCompletenessV1[] = [];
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
    const emi = emiRead.status === "fulfilled" ? emiRead.value : undefined;
    const allSources = [
      ...(compliance?.result.sources ?? []), ...(emi?.result.sources ?? []),
    ];
    const blocked = allSources.filter(source => source.disposition === "overlap_review_required");
    const missingPeriod = allSources.filter(source =>
      (source.sourceKind === "compliance" || source.sourceKind === "emi") &&
      source.disposition === "allocated" && !source.sourcePeriod);
    const incompleteDaily = allSources.filter(source => {
      if ((source.sourceKind !== "compliance" && source.sourceKind !== "emi") ||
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
