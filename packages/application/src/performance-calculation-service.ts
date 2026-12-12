import { performanceSourceResultV1 } from "../../domain/src/performance-source-readiness-v1";
import { applyPerformanceFullCostDriverTargetV1 } from "../../domain/src/performance-driver-target-v1";
import type { BreakevenPeriodResultV1 } from "../../domain/src/full-cost-breakeven";
import type { PerformancePreBusinessRecoveryDailyV1 } from "../../domain/src/performance-recovery-v1";
import {
  calculatePerformanceV1,
  type PerformanceCalculationInputV1,
  type PerformanceCalculationResultV1,
  type PerformanceDailyRevenueInputV1,
  type PerformanceDailyCostInputV1,
  type PreBusinessRecoverySourceV1,
  type PerformanceCompletenessV1,
  type PerformanceSourceRefV1,
} from "../../domain/src/performance-calculation-v1";

type DailyCostKind = PerformanceDailyCostInputV1["kind"];
export type PerformanceOperatingCostKindV1 = Exclude<DailyCostKind, "emi" | "compliance" | "pre-business-manual-recovery">;

export interface PerformanceSnapshotReadModel {
  prepareSnapshot?(from: string, to: string): Promise<void>;
  getSnapshotIdentity?(): Promise<string | undefined>;
  getSourceSnapshotIdentity?(): Promise<string | undefined>;
  releaseSnapshot?(): void;
}

export interface PerformanceBusinessSettingsReadModel {
  prepareSnapshot?(): Promise<void>;
  getSnapshotIdentity?(): Promise<string>;
  releaseSnapshot?(): void;
  getBusinessStartDate(): Promise<string>;
}
export interface PerformanceDriverTargetReadModel extends PerformanceSnapshotReadModel {
  getMonthlyTargetPaise(): Promise<number>;
}
export interface PerformanceRevenueReadModel extends PerformanceSnapshotReadModel {
  listVerifiedDailyRevenue(from: string, to: string): Promise<readonly PerformanceDailyRevenueInputV1[]>;
}
export interface PerformanceOperatingCostReadModel extends PerformanceSnapshotReadModel {
  calculateFullCost?(from: string, to: string): Promise<BreakevenPeriodResultV1>;
  listDailyCosts(from: string, to: string): Promise<readonly Readonly<{
    date: string; kind: PerformanceOperatingCostKindV1; amountPaise: number; verified: boolean;
    sourceRefs: PerformanceDailyCostInputV1["sourceRefs"];
  }>[]>;
}
export interface PerformanceEmiReadModel extends PerformanceSnapshotReadModel {
  listDailyEmiAllocations(from: string, to: string): Promise<readonly PerformanceDailyCostInputV1[]>;
}
export interface PerformanceComplianceReadModel extends PerformanceSnapshotReadModel {
  listDailyComplianceAllocations(from: string, to: string): Promise<readonly PerformanceDailyCostInputV1[]>;
}
export interface PerformanceManualPreBusinessCostReadModel extends PerformanceSnapshotReadModel {
  listDailyManualRecovery(from: string): Promise<readonly PerformancePreBusinessRecoveryDailyV1[]>;
}
export interface PerformanceCompletenessReadModel extends PerformanceSnapshotReadModel {
  getCompleteness(from: string, to: string): Promise<readonly PerformanceCompletenessV1[]>;
}

export type PerformanceCalculationReadModelsV1 = Readonly<{
  businessSettings: PerformanceBusinessSettingsReadModel;
  driverTarget: PerformanceDriverTargetReadModel;
  revenue: PerformanceRevenueReadModel;
  operatingCosts: PerformanceOperatingCostReadModel;
  emi: PerformanceEmiReadModel;
  compliance: PerformanceComplianceReadModel;
  manualPreBusinessCosts: PerformanceManualPreBusinessCostReadModel;
  completeness: PerformanceCompletenessReadModel;
}>;

/**
 * Application orchestration over independently owned read models. EMI and
 * Compliance are intentionally separate ports: neither may be hidden inside
 * a combined cost-allocation dependency or silently substituted for the other.
 */
export interface PerformanceCalculationSnapshotBoundaryPortV1 {
  capture(): Promise<Readonly<{ identity: string; fingerprint: string }>>;
}

export class PerformanceCalculationServiceV1 {
  constructor(
    private readonly sources: PerformanceCalculationReadModelsV1,
    private readonly snapshotBoundary?: PerformanceCalculationSnapshotBoundaryPortV1,
  ) {}

  async calculate(periodFrom: string, periodTo: string): Promise<PerformanceCalculationResultV1> {
    const snapshotSources = [...new Set([
      this.sources.operatingCosts, this.sources.emi, this.sources.compliance,
      this.sources.revenue, this.sources.driverTarget, this.sources.manualPreBusinessCosts,
      this.sources.completeness,
    ])] as unknown as PerformanceSnapshotReadModel[];
    const preparedSources = snapshotSources.filter(source =>
      typeof source.prepareSnapshot === "function");
    try {
      // Fence the complete shared record repository before any independently
      // owned source adapter captures its view. Per-source fingerprints alone
      // cannot detect two different source sets read on opposite sides of a
      // concurrent write.
      const repositorySnapshotBefore = await this.snapshotBoundary?.capture();
      await this.sources.businessSettings.prepareSnapshot?.();
      const businessStartDate = await this.sources.businessSettings.getBusinessStartDate();
      if (periodTo < businessStartDate) throw new Error("performance_period_before_business_start");
      await Promise.all(preparedSources.map(source =>
        (source as PerformanceSnapshotReadModel).prepareSnapshot!(businessStartDate, periodTo)));
      const snapshotIdentities = await Promise.all([
        this.sources.businessSettings.getSnapshotIdentity?.(),
        ...preparedSources.map(source =>
          (source as PerformanceSnapshotReadModel).getSnapshotIdentity?.()),
      ]);
      const sourceSnapshotIdentities = await Promise.all(preparedSources.map(source =>
        (source as PerformanceSnapshotReadModel).getSourceSnapshotIdentity?.()));
      const identitySet = new Set(snapshotIdentities.filter((value): value is string => Boolean(value)));
      if (identitySet.size > 1) throw new Error("performance_source_snapshot_revision_mismatch");
    // Keep source reads independent. A rejected read contributes an explicit
    // unavailable completeness entry and no rows; it must not erase unrelated
    // verified source results. The monthly target remains a hard prerequisite
    // for the target/passbook calculation and is therefore not defaulted.
    const [
      monthlyTargetRead, revenueRead, operatingCostsRead, emiRead,
      complianceRead, manualRecoveryRead, completenessRead,
    ] = await Promise.allSettled([
      this.sources.driverTarget.getMonthlyTargetPaise(),
      this.sources.revenue.listVerifiedDailyRevenue(businessStartDate, periodTo),
      this.sources.operatingCosts.listDailyCosts(businessStartDate, periodTo),
      this.sources.emi.listDailyEmiAllocations(businessStartDate, periodTo),
      this.sources.compliance.listDailyComplianceAllocations(businessStartDate, periodTo),
      this.sources.manualPreBusinessCosts.listDailyManualRecovery(businessStartDate),
      this.sources.completeness.getCompleteness(businessStartDate, periodTo),
    ]);
    // Both Full-Cost periods are calculated from the operating-cost adapter's
    // already-prepared projection. This keeps Fuel, Maintenance, expenses and
    // active-day evidence on the same source snapshot as Performance costs.
    const fullCostRead = this.sources.operatingCosts.calculateFullCost
      ? await Promise.allSettled([
          this.sources.operatingCosts.calculateFullCost(periodFrom, periodTo),
          this.sources.operatingCosts.calculateFullCost(businessStartDate, periodTo),
        ])
      : undefined;
    const monthlyDriverTargetPaise = monthlyTargetRead.status === "fulfilled"
      ? monthlyTargetRead.value : 0;
    const revenue = revenueRead.status === "fulfilled" ? revenueRead.value : [];
    const operatingCosts = operatingCostsRead.status === "fulfilled" ? operatingCostsRead.value : [];
    const emiCosts = emiRead.status === "fulfilled" ? emiRead.value : [];
    const complianceCosts = complianceRead.status === "fulfilled" ? complianceRead.value : [];
    const manualRecovery = manualRecoveryRead.status === "fulfilled" ? manualRecoveryRead.value : [];
    const completeness: PerformanceCompletenessV1[] = [
      ...(completenessRead.status === "fulfilled" ? completenessRead.value : []),
      ...([
        ["revenue", revenueRead],
        ["operating-costs", operatingCostsRead],
        ["emi", emiRead],
        ["compliance", complianceRead],
        ["manual-pre-business-costs", manualRecoveryRead],
        ["source-completeness", completenessRead],
      ] as const).flatMap(([source, outcome]) => outcome.status === "rejected" ? [{
        source,
        status: "unavailable" as const,
        detail: "Source read failed: " +
          (outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason)),
      }] : []),
    ];

    const sourceSnapshotIdentitiesAfter = await Promise.all(preparedSources.map(source =>
      (source as PerformanceSnapshotReadModel).getSourceSnapshotIdentity?.()));
    if (sourceSnapshotIdentities.some((identity, index) =>
      identity !== sourceSnapshotIdentitiesAfter[index])) {
      throw new Error("performance_source_snapshot_changed_during_calculation");
    }
    const repositorySnapshotAfter = await this.snapshotBoundary?.capture();
    if (repositorySnapshotBefore && repositorySnapshotAfter &&
        repositorySnapshotBefore.identity !== repositorySnapshotAfter.identity) {
      // Preserve the strict fence while making the exact concurrent mutations
      // observable in CI. IDs are diagnostic only; no changed record is ignored.
      const beforeRows = new Map<string, string>(
        (JSON.parse(repositorySnapshotBefore.identity) as Array<[string, number, string, string | null]>)
          .map(row => [row[0], JSON.stringify(row.slice(1))]),
      );
      const afterRows = new Map<string, string>(
        (JSON.parse(repositorySnapshotAfter.identity) as Array<[string, number, string, string | null]>)
          .map(row => [row[0], JSON.stringify(row.slice(1))]),
      );
      const changedIds = [...new Set([...beforeRows.keys(), ...afterRows.keys()])]
        .filter(id => beforeRows.get(id) !== afterRows.get(id))
        .sort()
        .slice(0, 20);
      throw new Error(
        "performance_global_source_snapshot_changed_during_calculation:" + changedIds.join(","),
      );
    }

    if (emiCosts.some(row => row.kind !== "emi")) throw new Error("performance_emi_read_model_kind_invalid");
    if (complianceCosts.some(row => row.kind !== "compliance")) throw new Error("performance_compliance_read_model_kind_invalid");
    const allowedOperatingKinds = new Set<string>([
      "fuel", "maintenance", "platform-fee", "traffic-challan", "toll-parking", "miscellaneous",
    ]);
    if (operatingCosts.some(row => !allowedOperatingKinds.has(row.kind))) {
      throw new Error("performance_operating_cost_contains_time_cost");
    }
    const preBusinessRecovery: PreBusinessRecoverySourceV1[] = [];
    const manualRecoveryCosts: PerformanceDailyCostInputV1[] = manualRecovery.map(row => ({
      date: row.date, kind: "pre-business-manual-recovery", amountPaise: row.amountPaise,
      verified: true, sourceRefs: row.sourceRefs?.length ? row.sourceRefs : [{
        sourceId: row.sourceId, revision: row.revision,
        ...(row.scheduleVersion !== undefined ? { scheduleVersion: row.scheduleVersion } : {}),
      }],
    }));

    // Bind the result to the complete set of source revisions actually read,
    // not merely the shared Business Start Date settings revision. Reject a
    // mixed revision for the same source before publishing any calculation.
    const sourceRevisionById = new Map<string, { revision: number; scheduleVersion?: number }>();
    const sourceRefs: PerformanceSourceRefV1[] = [
      ...revenue.flatMap(row => row.sourceRefs),
      ...operatingCosts.flatMap(row => row.sourceRefs),
      ...emiCosts.flatMap(row => row.sourceRefs),
      ...complianceCosts.flatMap(row => row.sourceRefs),
      ...manualRecovery.flatMap(row => row.sourceRefs ?? [{ sourceId: row.sourceId, revision: row.revision }]),
    ];
    for (const ref of sourceRefs) {
      if (!ref.sourceId.trim() || !Number.isSafeInteger(ref.revision) || ref.revision < 1 ||
          (ref.scheduleVersion !== undefined && (!Number.isSafeInteger(ref.scheduleVersion) || ref.scheduleVersion < 1))) {
        throw new Error("performance_source_provenance_invalid");
      }
      const previous = sourceRevisionById.get(ref.sourceId);
      if (previous && (previous.revision !== ref.revision ||
          (previous.scheduleVersion !== undefined && ref.scheduleVersion !== undefined &&
           previous.scheduleVersion !== ref.scheduleVersion))) {
        throw new Error("performance_source_revision_conflict");
      }
      sourceRevisionById.set(ref.sourceId, {
        revision: ref.revision,
        ...((ref.scheduleVersion ?? previous?.scheduleVersion) !== undefined
          ? { scheduleVersion: ref.scheduleVersion ?? previous?.scheduleVersion } : {}),
      });
    }
    const sourceRevisionFingerprint = [...sourceRevisionById]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([sourceId, value]) => sourceId + "@" + value.revision +
        (value.scheduleVersion === undefined ? "" : "#schedule-" + value.scheduleVersion))
      .join("|");
    const sourceSnapshotId = [
      ...(identitySet.size === 1 ? [...identitySet] : []),
      ...sourceSnapshotIdentitiesAfter.filter((value): value is string => Boolean(value)),
      ...(repositorySnapshotBefore ? [
        "performance-record-repository:" + repositorySnapshotBefore.fingerprint,
      ] : []),
      "performance-source-revisions:" + sourceRevisionFingerprint,
    ].join(";");
    const period = { from: periodFrom, to: periodTo };
    const refsFor = (rows: readonly { sourceRefs?: readonly PerformanceSourceRefV1[] }[]) =>
      rows.flatMap(row => row.sourceRefs ?? []);

    const resultFor = (id: string, outcome: PromiseSettledResult<unknown>, value: number,
      refs: readonly PerformanceSourceRefV1[]) => performanceSourceResultV1(
        id, outcome.status === "fulfilled" ? value : undefined,
        outcome.status === "rejected" ? (outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason)) : undefined,
        refs.map(ref => ({ sourceId: ref.sourceId, revision: ref.revision })), period,
      );
    const resultForCheckedSource = (id: string, outcome: PromiseSettledResult<unknown>, value: number,
      refs: readonly PerformanceSourceRefV1[], sourceIds: readonly string[]) => {
      const base = resultFor(id, outcome, value, refs);
      if (base.status !== "available") return base;
      if (completenessRead.status === "rejected") return base;
      const issue = completenessRead.value.find(item =>
        sourceIds.includes(item.source) && item.status !== "complete");
      return issue ? Object.freeze({
        componentId: id, status: issue.status === "unavailable" ? "unavailable" as const : "incomplete" as const,
        reason: issue.detail || "The source requires review.",
        provenance: refs.map(ref => ({ sourceId: ref.sourceId, revision: ref.revision })), period,
      }) : base;
    };
    const incompleteVerifiedSource = (id: string,
      refs: readonly PerformanceSourceRefV1[], period: Readonly<{ from: string; to: string }>) =>
      Object.freeze({
        componentId: id, status: "incomplete" as const,
        reason: "One or more source records are unverified; only a complete verified projection can be published.",
        provenance: refs.map(ref => ({ sourceId: ref.sourceId, revision: ref.revision })), period,
      });
    const operatingComponent = (id: string, rows: typeof operatingCosts, source: string) => {
      const verifiedRows = rows.filter(row => row.verified);
      const refs = refsFor(verifiedRows);
      if (operatingCostsRead.status === "rejected") return resultFor(id, operatingCostsRead, 0, refs);
      if (verifiedRows.length !== rows.length) return incompleteVerifiedSource(id, refs, period);
      return resultForCheckedSource(id, operatingCostsRead, verifiedRows.reduce((sum, row) => sum + row.amountPaise, 0),
        refs, [source, "source-completeness:operating-costs"]);
    };
    const verifiedRevenue = revenue.filter(row => row.verified);
    const revenueReadiness = revenueRead.status === "rejected"
      ? resultFor("revenue", revenueRead, 0, [])
      : verifiedRevenue.length !== revenue.length
        ? incompleteVerifiedSource("revenue", refsFor(verifiedRevenue), period)
        : resultForCheckedSource("revenue", revenueRead,
            verifiedRevenue.reduce((sum, row) => sum + row.grossFarePaise + row.cancellationFeePaise, 0),
            refsFor(verifiedRevenue), ["trip-financials", "trip-financials-and-backfills", "historical-trip-backfills", "source-completeness:revenue"]);
    const sourceReadiness = Object.freeze({
      revenue: revenueReadiness,
      fuel: operatingComponent("fuel", operatingCosts.filter(row => row.kind === "fuel"), "fuel-rate-history"),
      maintenance: operatingComponent("maintenance", operatingCosts.filter(row => row.kind === "maintenance"), "maintenance-accruals"),
      datedOperatingCosts: operatingComponent("dated-operating-costs", operatingCosts.filter(row => row.kind !== "fuel" && row.kind !== "maintenance"), "business-expenses"),
      emi: emiRead.status === "rejected"
        ? resultFor("emi", emiRead, 0, [])
        : emiCosts.some(row => !row.verified)
          ? incompleteVerifiedSource("emi", refsFor(emiCosts.filter(row => row.verified)), period)
          : resultForCheckedSource("emi", emiRead, emiCosts.reduce((sum, row) => sum + row.amountPaise, 0), refsFor(emiCosts), ["emi", "source-completeness:fixed-costs"]),
      compliance: complianceRead.status === "rejected"
        ? resultFor("compliance", complianceRead, 0, [])
        : complianceCosts.some(row => !row.verified)
          ? incompleteVerifiedSource("compliance", refsFor(complianceCosts.filter(row => row.verified)), period)
          : resultForCheckedSource("compliance", complianceRead, complianceCosts.reduce((sum, row) => sum + row.amountPaise, 0), refsFor(complianceCosts), ["compliance", "source-completeness:fixed-costs"]),
      manualPreBusinessCosts: resultForCheckedSource("manual-pre-business-costs", manualRecoveryRead, manualRecovery.reduce((sum, row) => sum + row.amountPaise, 0), manualRecovery.flatMap(row => row.sourceRefs ?? [{ sourceId: row.sourceId, revision: row.revision }]), ["manual-pre-business-costs"]),
      sourceCompleteness: completenessRead.status === "rejected"
        ? { componentId: "source-completeness", status: "unavailable" as const,
            reason: completenessRead.reason instanceof Error ? completenessRead.reason.message : String(completenessRead.reason),
            provenance: [], period }
        : completenessRead.value.some(item => item.status !== "complete")
          ? { componentId: "source-completeness",
              status: completenessRead.value.some(item => item.status === "unavailable") ? "unavailable" as const : "incomplete" as const,
              reason: completenessRead.value.filter(item => item.status !== "complete")
                .map(item => item.source + (item.detail ? ": " + item.detail : "")).join("; "),
              provenance: [], period }
          : { componentId: "source-completeness", status: "available" as const, value: true, provenance: [], period },
      driverTarget: resultFor("driver-target", monthlyTargetRead, monthlyDriverTargetPaise, []),
    });
    const input: PerformanceCalculationInputV1 = {
      businessStartDate, periodFrom, periodTo, monthlyDriverTargetPaise,
      revenue,
      costs: [...operatingCosts, ...emiCosts, ...complianceCosts, ...manualRecoveryCosts],
      preBusinessRecovery, preBusinessRecoveryDaily: manualRecovery, completeness, sourceSnapshotId, sourceReadiness,
    };
      const result = calculatePerformanceV1(input);
      const periodFullCost = fullCostRead?.[0];
      const lifetimeFullCost = fullCostRead?.[1];
      return applyPerformanceFullCostDriverTargetV1({
        result,
        revenue,
        fullCost: {
          ...(periodFullCost?.status === "fulfilled" ? { period: periodFullCost.value } : {}),
          ...(lifetimeFullCost?.status === "fulfilled" ? { lifetime: lifetimeFullCost.value } : {}),
          ...(periodFullCost?.status === "rejected" ? {
            periodFailureReason: periodFullCost.reason instanceof Error ? periodFullCost.reason.message : String(periodFullCost.reason),
          } : {}),
          ...(lifetimeFullCost?.status === "rejected" ? {
            lifetimeFailureReason: lifetimeFullCost.reason instanceof Error ? lifetimeFullCost.reason.message : String(lifetimeFullCost.reason),
          } : {}),
        },
      });
    } finally {
      preparedSources.forEach(source =>
        (source as PerformanceSnapshotReadModel).releaseSnapshot?.());
      this.sources.businessSettings.releaseSnapshot?.();
    }
  }
}
