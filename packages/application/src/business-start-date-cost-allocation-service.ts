import { allocateComplianceCostV1, allocatePreBusinessCostPoolV1, allocateScheduledEmisV1, buildBusinessStartDateAllocationResultV1, type BusinessStartDateAllocationResultV1, type ComplianceAllocationInputV1, type EmiAllocationRowV1 } from "../../domain/src/business-start-date-cost-allocation";
import type { PreBusinessRecoverySourceV1 } from "../../domain/src/performance-calculation-v1"; import type { BusinessSettingsService } from "./business-settings-service"; import type { ComplianceAnalysisService } from "./compliance-analysis-service";
import type { FinanceLoanService } from "./finance-loan-service"; import type { FinanceLoanPrepaymentService } from "./finance-loan-prepayment-service"; import type { FinanceLoanPaymentService, FinancePaymentEntryV1 } from "./finance-loan-payment-service";
import type { AtomicRecordRepository } from "../../core/src/repositories"; import type { RecordEnvelope } from "../../core/src/types";
import { AuthoritativeRecordSnapshotBoundaryV1 } from "./authoritative-record-snapshot-boundary";

const PROVENANCE_PREFIX = "reporting:business-start-date-cost-allocation:provenance:";
type AllocationProvenanceV1 = Readonly<{
  schemaVersion: 1;
  fingerprint: string;
  canonicalInputs: string;
  calculationId: string;
  calculationVersion: number;
  businessStartDate: string;
  businessSettingsRevision: number;
}>;

function fingerprint(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index++) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}


export type BusinessStartDateCostAllocationReportV1 = Readonly<{
  businessStartDate: string;
  businessSettingsSourceId: string;
  businessSettingsRevision: number;
  generatedAt: string;
  provenance?: Readonly<{ id: string; fingerprint: string }>;
  provenanceHistory?: readonly Readonly<{
    id: string; fingerprint: string; businessStartDate: string;
    businessSettingsRevision: number; calculationVersion: number; createdAt: string;
  }>[];
  sourceCorrectionRefs?: readonly Readonly<{
    sourceId: string;
    refs: readonly Readonly<{ sourceId: string; revision: number }>[];
  }>[];
  emiFailure?: string;
  complianceFailure?: string;
  manualFailure?: string;
  result: BusinessStartDateAllocationResultV1;
}>;

/**
 * Read-only reporting projection. It is rebuilt deterministically from the
 * current owning-service records on every read, so settings/source revisions
 * cannot leave a stale persisted allocation cache behind.
 */
export class BusinessStartDateCostAllocationService {
  private readonly snapshotBoundary?: AuthoritativeRecordSnapshotBoundaryV1;

  constructor(
    private readonly settings: Pick<BusinessSettingsService, "get">,
    private readonly complianceAnalysis: Pick<ComplianceAnalysisService, "getAllocationOverview"> &
      Partial<Pick<ComplianceAnalysisService, "listCorrectionReferences">>,
    private readonly loans: Pick<FinanceLoanService, "list">,
    private readonly prepayments: Pick<FinanceLoanPrepaymentService, "getScheduleHistory">,
    private readonly payments: Pick<FinanceLoanPaymentService, "list">,
    private readonly now: () => string = () => new Date().toISOString(),
    private readonly provenanceRepository?: AtomicRecordRepository,
    private readonly recordSource: RecordEnvelope<unknown>["source"] = "web",
    private readonly manualPreBusinessCosts?: Pick<{ listEntries(): Promise<readonly PreBusinessRecoverySourceV1[]>; getSourceSnapshotIdentity?(): Promise<string | undefined> }, "listEntries" | "getSourceSnapshotIdentity">,
  ) {
    this.snapshotBoundary = provenanceRepository
      ? new AuthoritativeRecordSnapshotBoundaryV1(provenanceRepository)
      : undefined;
  }

  private async retainProvenance(
    businessStartDate: string,
    businessSettingsRevision: number,
    result: BusinessStartDateAllocationResultV1,
    generatedAt: string,
    sourceCorrectionRefs: readonly Readonly<{ sourceId: string; refs: readonly Readonly<{ sourceId: string; revision: number }>[] }>[] = [],
  ): Promise<Readonly<{ id: string; fingerprint: string }> | undefined> {
    if (!this.provenanceRepository) return undefined;
    const canonicalInputs = JSON.stringify({
      calculationId: result.calculationId,
      calculationVersion: result.calculationVersion,
      businessStartDate,
      businessSettingsRevision,
      sources: result.sources.map(source => ({
        sourceId: source.sourceId, sourceKind: source.sourceKind, sourceVersion: source.sourceVersion,
        scheduleVersion: source.scheduleVersion, sourceAmountPaise: source.sourceAmountPaise,
        disposition: source.disposition, eligibleFrom: source.eligibleFrom, eligibleTo: source.eligibleTo,
      })).sort((left, right) => left.sourceId.localeCompare(right.sourceId)),
      sourceCorrectionRefs: sourceCorrectionRefs.map(item => ({
        sourceId: item.sourceId,
        refs: item.refs.map(ref => ({ ...ref })).sort((left, right) => left.sourceId.localeCompare(right.sourceId)),
      })).sort((left, right) => left.sourceId.localeCompare(right.sourceId)),
    });
    const digest = fingerprint(canonicalInputs);
    const id = PROVENANCE_PREFIX + digest;
    const existing = await this.provenanceRepository.get<AllocationProvenanceV1>(id);
    if (existing) {
      if (existing.data.schemaVersion !== 1 || existing.data.fingerprint !== digest ||
          existing.data.canonicalInputs !== canonicalInputs) {
        throw new Error("business_start_date_allocation_provenance_collision");
      }
      return Object.freeze({ id, fingerprint: digest });
    }
    const data: AllocationProvenanceV1 = {
      schemaVersion: 1, fingerprint: digest, canonicalInputs,
      calculationId: result.calculationId, calculationVersion: result.calculationVersion,
      businessStartDate, businessSettingsRevision,
    };
    const next: RecordEnvelope<AllocationProvenanceV1> = {
      id, schemaVersion: 1, createdAt: generatedAt, updatedAt: generatedAt,
      source: this.recordSource, revision: 1, data,
    };
    const committed = await this.provenanceRepository.compareAndSet(id, null, next);
    if (!committed) {
      const replay = await this.provenanceRepository.get<AllocationProvenanceV1>(id);
      if (!replay || replay.data.fingerprint !== digest || replay.data.canonicalInputs !== canonicalInputs) {
        throw new Error("business_start_date_allocation_provenance_write_conflict");
      }
    }
    return Object.freeze({ id, fingerprint: digest });
  }

  private async getProvenanceHistory() {
    if (!this.provenanceRepository) return undefined;
    const rows = (await this.provenanceRepository.list<AllocationProvenanceV1>())
      .filter(row => row.id.startsWith(PROVENANCE_PREFIX))
      .filter(row => row.data?.schemaVersion === 1 && typeof row.data.fingerprint === "string")
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id));
    return Object.freeze(rows.map(row => Object.freeze({
      id: row.id, fingerprint: row.data.fingerprint, businessStartDate: row.data.businessStartDate,
      businessSettingsRevision: row.data.businessSettingsRevision,
      calculationVersion: row.data.calculationVersion, createdAt: row.createdAt,
    })));
  }

  async getReport(): Promise<BusinessStartDateCostAllocationReportV1> {
    return this.getCombinedReport();
  }

  /** Reads only Compliance-owned inputs; a loan/prepayment/payment read cannot block Compliance. */
  async getComplianceReport(): Promise<BusinessStartDateCostAllocationReportV1> {
    return this.getReportForSources("compliance");
  }

  /** Reads only EMI-owned inputs; a Compliance overview/correction read cannot block EMI. */
  async getEmiReport(): Promise<BusinessStartDateCostAllocationReportV1> {
    return this.getReportForSources("emi");
  }

  /** One canonical pool composed from independently read EMI, Compliance and manual source owners. */
  async getCombinedReport(): Promise<BusinessStartDateCostAllocationReportV1> {
    const repositorySnapshotBefore = await this.snapshotBoundary?.capture();
    const [allRead, manualRead] = await Promise.allSettled([
      this.getReportForSources("all", false),
      this.manualPreBusinessCosts ? this.manualPreBusinessCosts.listEntries() : Promise.reject(new Error("business_start_date_manual_cost_source_unavailable")),
    ]);
    let baseline: BusinessStartDateCostAllocationReportV1 | undefined;
    let sources: Array<BusinessStartDateCostAllocationReportV1["result"]["sources"][number]> = [];
    let sourceCorrectionRefs: Array<NonNullable<BusinessStartDateCostAllocationReportV1["sourceCorrectionRefs"]>[number]> = [];
    let emiFailure: string | undefined;
    let complianceFailure: string | undefined;
    if (allRead.status === "fulfilled") {
      baseline = allRead.value;
      sources = [...allRead.value.result.sources];
      sourceCorrectionRefs = [...(allRead.value.sourceCorrectionRefs ?? [])];
    } else {
      const [emiRead, complianceRead] = await Promise.allSettled([this.getEmiReport(), this.getComplianceReport()]);
      baseline = emiRead.status === "fulfilled" ? emiRead.value
        : complianceRead.status === "fulfilled" ? complianceRead.value : undefined;
      if (emiRead.status === "fulfilled") {
        sources = [...sources, ...emiRead.value.result.sources];
        sourceCorrectionRefs.push(...(emiRead.value.sourceCorrectionRefs ?? []));
      } else emiFailure = emiRead.reason instanceof Error ? emiRead.reason.message : String(emiRead.reason);
      if (complianceRead.status === "fulfilled") {
        sources = [...sources, ...complianceRead.value.result.sources];
        sourceCorrectionRefs.push(...(complianceRead.value.sourceCorrectionRefs ?? []));
      } else complianceFailure = complianceRead.reason instanceof Error ? complianceRead.reason.message : String(complianceRead.reason);
      if (emiRead.status === "fulfilled" && complianceRead.status === "fulfilled" &&
          (emiRead.value.businessStartDate !== complianceRead.value.businessStartDate ||
           emiRead.value.businessSettingsSourceId !== complianceRead.value.businessSettingsSourceId ||
           emiRead.value.businessSettingsRevision !== complianceRead.value.businessSettingsRevision)) {
        throw new Error("business_start_date_cost_allocation_snapshot_mismatch");
      }
    }
    const settings = baseline ? undefined : await this.settings.get();
    if (!baseline && !settings) throw new Error("business_start_date_not_configured");
    const businessStartDate = baseline?.businessStartDate ?? settings!.data.businessStartDate;
    const businessSettingsSourceId = baseline?.businessSettingsSourceId ?? settings!.id;
    const businessSettingsRevision = baseline?.businessSettingsRevision ?? settings!.revision;
    const manualSources = manualRead.status === "fulfilled" ? manualRead.value : [];
    const isValidManualDate = (value: string | undefined): value is string => !!value &&
      /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + "T00:00:00.000Z")) &&
      new Date(value + "T00:00:00.000Z").toISOString().slice(0, 10) === value;
    const manualReviewSources = manualSources.filter(source => source.reviewRequired || !isValidManualDate(source.businessDate))
      .map(source => Object.freeze({
        sourceId: source.sourceId, sourceKind: "manual" as const, sourceVersion: source.revision,
        sourceAmountPaise: source.amountPaise, disposition: "source_review_required" as const,
        reviewReason: source.reviewRequired ?? "Manual pre-business cost requires an explicitly reviewed effective date.",
        ...(source.sourceRefs?.length ? { sourceRefs: source.sourceRefs.map(ref => ({ sourceId: ref.sourceId, revision: ref.revision })) } : {}),
        daily: Object.freeze([]),
      }));
    const eligibleManualSources = manualSources.filter(source => !source.reviewRequired &&
      isValidManualDate(source.businessDate) && source.businessDate! < businessStartDate);
    const useExistingPool = eligibleManualSources.length === 0 && baseline !== undefined &&
      (allRead.status === "fulfilled" || !!emiFailure || !!complianceFailure);
    let result: BusinessStartDateAllocationResultV1;
    if (useExistingPool) {
      const base = baseline!.result;
      result = Object.freeze({
        ...base, sources: Object.freeze([...base.sources, ...manualReviewSources]),
        withheldAmountPaise: base.withheldAmountPaise + manualReviewSources.reduce((sum, source) => sum + source.sourceAmountPaise, 0),
      });
    } else {
      sources = sources.filter(source => source.disposition !== "pre_business_pool_summary")
        .map(source => source.disposition === "allocated" && source.sourcePeriod !== undefined && source.sourcePeriod.from < businessStartDate
          ? Object.freeze({ ...source, disposition: "pre_business_historical" as const, daily: Object.freeze([]) })
          : source);
      sources.push(...manualReviewSources);
      for (const source of eligibleManualSources) sources.push(Object.freeze({
        sourceId: source.sourceId, sourceKind: "manual" as const, sourceVersion: source.revision,
        sourceAmountPaise: source.amountPaise, disposition: "pre_business_historical" as const,
        sourcePeriod: Object.freeze({ from: source.businessDate!, to: source.businessDate!, label: source.note }),
        ...(source.sourceRefs?.length ? { sourceRefs: source.sourceRefs.map(ref => ({ sourceId: ref.sourceId, revision: ref.revision })) } : {}),
        daily: Object.freeze([]),
      }));
      result = buildBusinessStartDateAllocationResultV1(businessStartDate, allocatePreBusinessCostPoolV1(businessStartDate, sources));
    }
    sourceCorrectionRefs.push(...manualSources.filter(source => source.sourceRefs?.length).map(source => ({
      sourceId: source.sourceId,
      refs: source.sourceRefs!.map(ref => ({ sourceId: ref.sourceId, revision: ref.revision })),
    })));
    const generatedAt = this.now();
    await this.snapshotBoundary?.assertUnchanged(
      repositorySnapshotBefore, "business_start_date_cost_allocation_source_snapshot_changed_during_calculation",
    );
    const provenance = await this.retainProvenance(businessStartDate, businessSettingsRevision, result, generatedAt, sourceCorrectionRefs);
    const provenanceHistory = await this.getProvenanceHistory();
    return Object.freeze({
      businessStartDate, businessSettingsSourceId, businessSettingsRevision, generatedAt,
      ...(provenance ? { provenance } : {}),
      ...(provenanceHistory ? { provenanceHistory } : {}),
      ...(sourceCorrectionRefs.length ? { sourceCorrectionRefs: Object.freeze(sourceCorrectionRefs) } : {}),
      ...(emiFailure ? { emiFailure } : {}),
      ...(complianceFailure ? { complianceFailure } : {}),
      ...(manualRead.status === "rejected" ? { manualFailure: manualRead.reason instanceof Error ? manualRead.reason.message : String(manualRead.reason) } : {}),
      result,
    });
  }
  private async getReportForSources(
    mode: "all" | "compliance" | "emi", persistProvenance = true,
  ): Promise<BusinessStartDateCostAllocationReportV1> {
    const repositorySnapshotBefore = await this.snapshotBoundary?.capture();
    const [settings, overview, loans] = await Promise.all([
      this.settings.get(),
      mode !== "emi" ? this.complianceAnalysis.getAllocationOverview() : Promise.resolve(undefined),
      mode !== "compliance" ? this.loans.list() : Promise.resolve(undefined),
    ]);
    if (!settings) throw new Error("business_start_date_not_configured");
    const businessStartDate = settings.data.businessStartDate;
    const sourceCorrectionRefs = overview && this.complianceAnalysis.listCorrectionReferences
      ? (await Promise.all(overview.records.map(async record => ({
          sourceId: record.id,
          refs: await this.complianceAnalysis.listCorrectionReferences!(record.id),
        })))).filter(item => item.refs.length > 0)
      : [];
    const sources = [];

    for (const record of overview?.records ?? []) {
      const related = (overview?.overlaps ?? []).filter(item =>
        (item.firstRecordId === record.id || item.secondRecordId === record.id) &&
        item.reviewStatus !== "confirmed");
      const input: ComplianceAllocationInputV1 = {
        id: record.id, revision: record.revision,
        complianceName: record.data.complianceName,
        validFrom: record.data.validFrom, validTo: record.data.validTo,
        totalCostPaise: record.data.totalCostPaise, overlapReviewStatus: "confirmed",
      };
      const base = allocateComplianceCostV1(businessStartDate, input);
      if (!related.length) {
        sources.push(base);
        continue;
      }
      if (base.disposition === "pre_business_historical") {
        // A pre-start source is pooled as one indivisible amount. If its
        // validity participates in an unresolved overlap, withhold the full
        // amount rather than silently pooling an amount under review.
        sources.push(Object.freeze({
          ...base, sourceId: record.id + ":overlap-withheld",
          disposition: "overlap_review_required" as const,
        }));
        continue;
      }
      if (base.disposition !== "allocated") {
        sources.push(base);
        continue;
      }
      // Withhold only the unresolved/rejected/stale overlap dates. Valid
      // non-overlap dates remain usable instead of losing the entire record.
      const blocked = new Set<string>();
      for (const overlap of related) {
        const from = overlap.from < businessStartDate ? businessStartDate : overlap.from;
        if (overlap.to < from) continue;
        for (let time = Date.parse(from + "T00:00:00.000Z");
             time <= Date.parse(overlap.to + "T00:00:00.000Z"); time += 86_400_000) {
          blocked.add(new Date(time).toISOString().slice(0, 10));
        }
      }
      const allocatedRows = base.daily.filter(row => !blocked.has(row.date));
      const withheldRows = base.daily.filter(row => blocked.has(row.date));
      const allocatedAmount = allocatedRows.reduce((sum, row) => sum + row.amountPaise, 0);
      const withheldAmount = withheldRows.reduce((sum, row) => sum + row.amountPaise, 0);
      if (allocatedAmount > 0) sources.push(Object.freeze({
        ...base, sourceId: record.id + ":allocated", sourceAmountPaise: allocatedAmount,
        eligibleFrom: allocatedRows[0].date, eligibleTo: allocatedRows[allocatedRows.length - 1].date,
        daily: Object.freeze(allocatedRows.map(row => Object.freeze({ ...row, sourceId: record.id + ":allocated" }))),
      }));
      if (withheldAmount > 0) sources.push(Object.freeze({
        sourceId: record.id + ":overlap-withheld", sourceKind: "compliance" as const,
        sourceVersion: record.revision, sourceAmountPaise: withheldAmount,
        disposition: "overlap_review_required" as const,
        eligibleFrom: withheldRows[0].date, eligibleTo: withheldRows[withheldRows.length - 1].date,
        daily: Object.freeze([]),
      }));
    }

    const loanHistories = await Promise.all((loans ?? []).map(async loan => ({
      loan, history: await this.prepayments.getScheduleHistory(loan.id),
      payments: await this.payments.list(loan.id),
    })));
    for (const { loan, history, payments } of loanHistories) {
      const settlement = payments.find((entry): entry is Extract<FinancePaymentEntryV1, { kind: "settlement" }> =>
        entry.kind === "settlement");
      const settlementVersion = settlement?.scheduleVersion;
      const orderedVersions = [...history.versions]
        .filter(item => settlementVersion === undefined || item.version <= settlementVersion)
        .sort((left, right) => left.version - right.version);
      const selected = orderedVersions.find(item => item.version === (settlementVersion ?? history.currentScheduleVersion));
      if (!selected) throw new Error("business_start_date_emi_schedule_version_missing");

      // Compose immutable schedule history. Each old version contributes only
      // through the day before the first due date in its replacement schedule;
      // this retains the open EMI period instead of dropping it on prepayment.
      const compositeRows: EmiAllocationRowV1[] = [];
      for (let index = 0; index < orderedVersions.length; index++) {
        const version = orderedVersions[index];
        const nextVersionFirstDue = orderedVersions[index + 1]?.rows
          .map(row => row.dueDate).sort()[0];
        const versionRows = version.rows
          .filter(row => !nextVersionFirstDue || row.dueDate < nextVersionFirstDue)
          .map(row => ({
            installmentNumber: row.installmentNumber,
            dueDate: row.dueDate,
            installmentAmountPaise: row.installmentAmountPaise,
            scheduleVersion: version.version,
          }));
        compositeRows.push(...versionRows);
      }
      if (!compositeRows.length) continue;
      sources.push(...allocateScheduledEmisV1(businessStartDate, {
        loanId: loan.id,
        loanRevision: loan.revision,
        scheduleVersion: selected.version,
        rows: compositeRows,
        ...(settlement ? { allocationEndDate: settlement.businessDate } : {}),
      }));
    }

    const generatedAt = this.now();
    const pooledSources = allocatePreBusinessCostPoolV1(businessStartDate, sources);
    const result = buildBusinessStartDateAllocationResultV1(businessStartDate, pooledSources);
    await this.snapshotBoundary?.assertUnchanged(
      repositorySnapshotBefore,
      "business_start_date_cost_allocation_source_snapshot_changed_during_calculation",
    );
    // Only the combined report is a canonical whole-allocation provenance
    // snapshot. Component-only reads must not be persisted as if they covered
    // both EMI and Compliance inputs.
    const provenance = mode === "all" && persistProvenance
      ? await this.retainProvenance(businessStartDate, settings.revision, result, generatedAt, sourceCorrectionRefs)
      : undefined;
    const provenanceHistory = mode === "all" && persistProvenance ? await this.getProvenanceHistory() : undefined;
    return Object.freeze({
      businessStartDate,
      businessSettingsSourceId: settings.id,
      businessSettingsRevision: settings.revision,
      generatedAt,
      ...(provenance ? { provenance } : {}),
      ...(provenanceHistory ? { provenanceHistory } : {}),
      ...(sourceCorrectionRefs.length ? {
        sourceCorrectionRefs: Object.freeze(sourceCorrectionRefs.map(item => Object.freeze({
          sourceId: item.sourceId,
          refs: Object.freeze(item.refs.map(ref => Object.freeze({ ...ref }))),
        }))),
      } : {}),
      result,
    });
  }
}
