import { describe, expect, it } from "vitest";
import { BusinessStartDateCostAllocationService } from "../packages/application/src/business-start-date-cost-allocation-service";
import type { PreBusinessRecoverySourceV1 } from "../packages/domain/src/performance-calculation-v1";
const loanId = "feature:finance:loan:123e4567-e89b-42d3-a456-426614174000";
const loan = {
  id: loanId, schemaVersion: 1, createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z", source: "web", revision: 4,
  data: { schemaVersion: 1, kind: "loan", lifecycleState: "active",
    details: { loanName: "Vehicle loan", lenderName: "Lender", vehicleId: "feature:vehicle:MH01AB1234",
      principalPaise: 100_000, annualInterestRateBasisPoints: 1200,
      loanStartDate: "2026-01-01", tenureMonths: 3, firstEmiDate: "2026-01-01" },
    currentScheduleVersion: 1, scheduleVersions: [] },
};
const complianceRecord = {
  id: "feature:compliance:123e4567-e89b-42d3-a456-426614174001",
  schemaVersion: 1, createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z", source: "web", revision: 2,
  data: { schemaVersion: 1, vehicleId: "feature:vehicle:MH01AB1234",
    complianceName: "Insurance", validFrom: "2026-01-01", validTo: "2026-02-28", totalCostPaise: 1_000 },
};
const rows = [
  { installmentNumber: 1, dueDate: "2026-01-01", installmentAmountPaise: 3_100 },
  { installmentNumber: 2, dueDate: "2026-02-01", installmentAmountPaise: 2_800 },
  { installmentNumber: 3, dueDate: "2026-03-01", installmentAmountPaise: 3_100 },
];
function createService(options: { settlement?: boolean; overlap?: boolean; records?: typeof complianceRecord[];
  onComplianceRead?: () => void; onLoanRead?: () => void } = {}, provenanceRepository?: unknown,
  manualPreBusinessCosts?: { listEntries(): Promise<readonly PreBusinessRecoverySourceV1[]> }) {
  const overview = {
    records: options.records ?? (options.overlap ? [complianceRecord, {
      ...complianceRecord, id: "feature:compliance:123e4567-e89b-42d3-a456-426614174002",
      data: { ...complianceRecord.data, validFrom: "2026-02-01", validTo: "2026-03-31" },
    }] : [complianceRecord]),
    reviews: [], gaps: [],
    overlaps: options.overlap ? [{
      vehicleId: complianceRecord.data.vehicleId, complianceName: "Insurance",
      firstRecordId: complianceRecord.id,
      secondRecordId: "feature:compliance:123e4567-e89b-42d3-a456-426614174002",
      from: "2026-02-01", to: "2026-02-28", days: 28,
      reviewStatus: "unreviewed",
    }] : [],
  };
  return new BusinessStartDateCostAllocationService(
    { async get() { return { id: "feature:business-settings:business", revision: 7,
      data: { schemaVersion: 1, businessStartDate: "2026-02-15" } }; } } as never,
    {
      async getAllocationOverview() { options.onComplianceRead?.(); return overview; },
      async listCorrectionReferences(targetRecordId: string) {
        return targetRecordId === complianceRecord.id
          ? [{ sourceId: "historical-correction:compliance-premium", revision: 1 }]
          : [];
      },
    } as never,
    { async list() { options.onLoanRead?.(); return [loan]; } } as never,
    { async getScheduleHistory() { return {
      currentScheduleVersion: 2,
      versions: [
        { version: 1, effectiveDate: "2026-01-01", createdAt: "2026-01-01T00:00:00.000Z",
          label: "Original schedule", rows, regularEmiPaise: 3_100,
          principalPaise: 100_000, totalInterestPaise: 0, totalScheduledPaymentsPaise: 9_000 },
        { version: 2, effectiveDate: "2026-01-15", createdAt: "2026-01-15T00:00:00.000Z",
          label: "Prepayment", rows: rows.filter(row => row.dueDate > "2026-01-15"),
          regularEmiPaise: 2_800,
          principalPaise: 90_000, totalInterestPaise: 0, totalScheduledPaymentsPaise: 5_900 },
      ], prepayments: [],
    }; } } as never,
    { async list() { return options.settlement ? [{
      kind: "settlement", id: "settlement-1", commandId: "settlement-1", loanId,
      businessDate: "2026-02-01", amountPaise: 90_000, method: "bank_transfer",
      scheduleVersion: 2, paidThroughInstallment: 2,
      createdAt: "2026-02-01T00:00:00.000Z", source: "web", status: "committed",
    }] : []; } } as never,
    () => "2026-11-13T00:00:00.000Z",
    provenanceRepository as never,
    undefined,
    manualPreBusinessCosts as never,
  );
}
describe("BusinessStartDateCostAllocationService", () => {
  it("reports the manual recovery source as unavailable when it is not configured", async () => {
    const report = await createService().getCombinedReport();
    expect(report.manualFailure).toBe("business_start_date_manual_cost_source_unavailable");
  });
  it("reads EMI allocation without touching Compliance records or correction chains", async () => {
    let complianceReads = 0;
    const report = await createService({
      onComplianceRead: () => { complianceReads++; throw new Error("compliance_source_unavailable"); },
    }).getEmiReport();
    expect(complianceReads).toBe(0);
    expect(report.result.sources.every(source => source.sourceKind === "emi" || source.sourceKind === "pre-business-pool"))
      .toBe(true);
    expect(report.result.sources.some(source => source.sourceKind === "emi")).toBe(true);
  });
  it("does not persist a component-only report as canonical combined allocation provenance", async () => {
    const records = new Map<string, any>();
    const repository = {
      async get(id: string) { return records.get(id); },
      async list() { return [...records.values()]; },
      async compareAndSet(id: string, expectedRevision: number | null, next: any) {
        if (expectedRevision === null ? records.has(id) : records.get(id)?.revision !== expectedRevision) return false;
        records.set(id, next);
        return true;
      },
    };
    const report = await createService({}, repository).getEmiReport();
    expect(report.provenance).toBeUndefined();
    expect(report.provenanceHistory).toBeUndefined();
    expect(records.size).toBe(0);
  });
  it("reads Compliance allocation without touching loans, prepayments, or EMI payments", async () => {
    let loanReads = 0;
    const report = await createService({
      onLoanRead: () => { loanReads++; throw new Error("loan_source_unavailable"); },
    }).getComplianceReport();
    expect(loanReads).toBe(0);
    expect(report.result.sources.every(source => source.sourceKind === "compliance" || source.sourceKind === "pre-business-pool"))
      .toBe(true);
    expect(report.result.sources.some(source => source.sourceKind === "compliance")).toBe(true);
  });
  it("ignores concurrent non-financial form-draft updates while fencing committed source records", async () => {
    const draftId = "__sam_travels_form_working_copy__:admin.misc-business-expense:123e4567-e89b-42d3-a456-426614174099";
    const draft = {
      id: draftId, schemaVersion: 1, createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z", source: "web", revision: 1,
      data: { formId: "admin.misc-business-expense", status: "draft" },
    };
    const records = new Map<string, any>([[complianceRecord.id, complianceRecord], [draftId, draft]]);
    const repository = {
      async get(id: string) { return records.get(id); },
      async list() { return [...records.values()]; },
      async compareAndSet(id: string, expectedRevision: number | null, next: any) {
        if (expectedRevision === null ? records.has(id) : records.get(id)?.revision !== expectedRevision) return false;
        records.set(id, next);
        return true;
      },
    };
    const service = new BusinessStartDateCostAllocationService(
      { async get() { return { id: "feature:business-settings:business", revision: 7,
        data: { schemaVersion: 1, businessStartDate: "2026-02-15" } }; } } as never,
      {
        async getAllocationOverview() {
          records.set(draftId, { ...draft, revision: 2, updatedAt: "2026-11-13T00:00:01.000Z" });
          return { records: [complianceRecord], reviews: [], gaps: [], overlaps: [] };
        },
        async listCorrectionReferences() { return []; },
      } as never,
      { async list() { return []; } } as never,
      { async getScheduleHistory() { throw new Error("unexpected_loan_schedule_read"); } } as never,
      { async list() { return []; } } as never,
      () => "2026-11-13T00:00:00.000Z",
      repository as never,
    );
    await expect(service.getReport()).resolves.toMatchObject({ businessStartDate: "2026-02-15" });
    expect(records.get(draftId)?.revision).toBe(2);
    expect(records.get(complianceRecord.id)?.revision).toBe(complianceRecord.revision);
  });
  it("rejects a mixed-revision direct allocation read before persisting provenance", async () => {
    const records = new Map<string, any>([[complianceRecord.id, complianceRecord]]);
    const repository = {
      async get(id: string) { return records.get(id); },
      async list() { return [...records.values()]; },
      async compareAndSet(id: string, expectedRevision: number | null, next: any) {
        if (expectedRevision === null ? records.has(id) : records.get(id)?.revision !== expectedRevision) return false;
        records.set(id, next);
        return true;
      },
    };
    const service = new BusinessStartDateCostAllocationService(
      { async get() { return { id: "feature:business-settings:business", revision: 7,
        data: { schemaVersion: 1, businessStartDate: "2026-02-15" } }; } } as never,
      {
        async getAllocationOverview() {
          records.set(complianceRecord.id, {
            ...complianceRecord, revision: complianceRecord.revision + 1,
            updatedAt: "2026-11-13T00:00:01.000Z",
          });
          return { records: [complianceRecord], reviews: [], gaps: [], overlaps: [] };
        },
        async listCorrectionReferences() { return []; },
      } as never,
      { async list() { return []; } } as never,
      { async getScheduleHistory() { throw new Error("unexpected_loan_schedule_read"); } } as never,
      { async list() { return []; } } as never,
      () => "2026-11-13T00:00:00.000Z",
      repository as never,
    );
    await expect(service.getReport()).rejects.toThrow(
      "business_start_date_cost_allocation_source_snapshot_changed_during_calculation",
    );
    expect([...records.keys()]).toEqual([complianceRecord.id]); expect(records.get(complianceRecord.id)?.revision).toBe(complianceRecord.revision + 1);
  });
  it("composes EMI, Compliance and dated manual costs exactly once in one shared 18-month pool", async () => {
    const manualId = "feature:performance:pre-business-cost:55555555-5555-4555-8555-555555555555";
    const report = await createService({}, undefined, {
      async listEntries() { return [{
        sourceId: manualId, revision: 1, amountPaise: 5_000, note: "Pre-launch setup",
        origin: "manual", businessDate: "2026-01-15",
        sourceRefs: [{ sourceId: manualId, revision: 1 },
          { sourceId: "feature:performance:pre-business-cost-date-assignment:" + encodeURIComponent(manualId) + ":1", revision: 1 }],
      }]; },
    }).getCombinedReport();
    const members = report.result.sources.filter(source =>
      source.sourceKind === "emi" || source.sourceKind === "compliance" || source.sourceKind === "manual");
    const summaries = report.result.sources.filter(source =>
      source.sourceKind === "pre-business-pool" && source.disposition === "pre_business_pool_summary");
    expect(members.some(source => source.sourceKind === "emi" && source.sourcePeriod !== undefined && source.sourcePeriod.from < report.businessStartDate)).toBe(true);
    expect(members.some(source => source.sourceKind === "compliance" && source.sourcePeriod !== undefined && source.sourcePeriod.from < report.businessStartDate)).toBe(true);
    expect(members).toContainEqual(expect.objectContaining({
      sourceId: manualId, sourceKind: "manual", disposition: "allocated",
      sourceRefs: expect.arrayContaining([expect.objectContaining({ sourceId: manualId, revision: 1 })]),
    }));
    expect(summaries).toHaveLength(1);
    expect(summaries[0].sourceAmountPaise).toBe(11_900);
    expect(summaries[0].daily.reduce((sum, row) => sum + row.amountPaise, 0)).toBe(11_900);
    expect(report.result.sources.filter(source => source.sourceId === manualId)).toHaveLength(1);
  });
  it("isolates manual source failure while retaining successful EMI and Compliance allocation members", async () => {
    const report = await createService({}, undefined, {
      async listEntries() { throw new Error("manual_source_unavailable"); },
    }).getCombinedReport();
    expect(report.manualFailure).toContain("manual_source_unavailable");
    expect(report.result.sources.some(source => source.sourceKind === "emi")).toBe(true);
    expect(report.result.sources.some(source => source.sourceKind === "compliance")).toBe(true);
  });
  it("preserves Compliance and manual members when the independent EMI source fails", async () => {
    const report = await createService({
      onLoanRead: () => { throw new Error("emi_source_unavailable"); },
    }, undefined, {
      async listEntries() { return [{
        sourceId: "manual-valid", revision: 1, amountPaise: 1_000, note: "Before start",
        origin: "manual", businessDate: "2026-01-10",
      }]; },
    }).getCombinedReport();
    expect(report.emiFailure).toContain("emi_source_unavailable");
    expect(report.result.sources.some(source => source.sourceKind === "compliance")).toBe(true);
    expect(report.result.sources.some(source => source.sourceKind === "manual")).toBe(true);
  });
  it("preserves EMI and manual members when the independent Compliance source fails", async () => {
    const report = await createService({
      onComplianceRead: () => { throw new Error("compliance_source_unavailable"); },
    }, undefined, {
      async listEntries() { return [{
        sourceId: "manual-valid", revision: 1, amountPaise: 1_000, note: "Before start",
        origin: "manual", businessDate: "2026-01-10",
      }]; },
    }).getCombinedReport();
    expect(report.complianceFailure).toContain("compliance_source_unavailable");
    expect(report.result.sources.some(source => source.sourceKind === "emi")).toBe(true);
    expect(report.result.sources.some(source => source.sourceKind === "manual")).toBe(true);
  });
  it("withholds undated manual costs for review and excludes post-start entries from the pre-business pool", async () => {
    const report = await createService({}, undefined, {
      async listEntries() { return [
        { sourceId: "manual-undated", revision: 1, amountPaise: 600, note: "Unknown date", origin: "manual" },
        { sourceId: "manual-on-start", revision: 1, amountPaise: 700, note: "On start", origin: "manual", businessDate: "2026-02-15" },
        { sourceId: "manual-after-start", revision: 1, amountPaise: 800, note: "Later expense", origin: "manual", businessDate: "2026-02-16" },
      ]; },
    }).getCombinedReport();
    expect(report.result.sources).toContainEqual(expect.objectContaining({
      sourceId: "manual-undated", disposition: "source_review_required",
    }));
    expect(report.result.sources.some(source => source.sourceId === "manual-on-start" || source.sourceId === "manual-after-start")).toBe(false);
    expect(report.result.withheldAmountPaise).toBe(600);
  });
  it("rebuilds current Compliance and effective prepayment EMI schedule allocations from owner services", async () => {
    const report = await createService().getReport();
    expect(report.businessStartDate).toBe("2026-02-15");
    expect(report.businessSettingsRevision).toBe(7);
    expect(report.result.allocatedAmountPaise).toBe(10_000);
    expect(report.result.sources.some(item => item.sourceKind === "emi" && item.scheduleVersion === 2)).toBe(true);
    expect(report.result.daily.every(item => item.date >= report.businessStartDate)).toBe(true);
    expect(report.result.monthly.reduce((sum,item)=>sum+item.amountPaise,0)).toBe(10_000);
  });
  it("carries Compliance correction-chain references into the allocation provenance", async () => {
    const records = new Map<string, any>();
    const repository = {
      async get(id: string) { return records.get(id); },
      async list() { return [...records.values()]; },
      async compareAndSet(id: string, expectedRevision: number | null, next: any) {
        if (expectedRevision === null ? records.has(id) : records.get(id)?.revision !== expectedRevision) return false;
        records.set(id, next);
        return true;
      },
    };
    const report = await createService({}, repository).getReport();
    expect(report.sourceCorrectionRefs).toContainEqual({
      sourceId: complianceRecord.id,
      refs: [{ sourceId: "historical-correction:compliance-premium", revision: 1 }],
    });
    expect([...records.values()][0].data.canonicalInputs).toContain("historical-correction:compliance-premium");
  });
  it("uses the corrected Compliance premium in the pre-business pool without mutating the source record", async () => {
    const corrected = {
      ...complianceRecord,
      data: { ...complianceRecord.data, totalCostPaise: 1_200 },
    };
    const report = await createService({ records: [corrected] }).getReport();
    const source = report.result.sources.find(item => item.sourceId === complianceRecord.id)!;
    expect(source.sourceAmountPaise).toBe(1_200);
    expect(source.daily.reduce((sum, row) => sum + row.amountPaise, 0)).toBe(1_200);
    expect(report.sourceCorrectionRefs).toContainEqual({
      sourceId: complianceRecord.id,
      refs: [{ sourceId: "historical-correction:compliance-premium", revision: 1 }],
    });
    expect(complianceRecord.data.totalCostPaise).toBe(1_000);
  });
  it("keeps a pre-start Compliance source in the pool and allocates a post-start renewal normally", async () => {
    const renewal = {
      ...complianceRecord,
      id: "feature:compliance:123e4567-e89b-42d3-a456-426614174099",
      revision: 1,
      data: {
        ...complianceRecord.data,
        validFrom: "2026-03-01",
        validTo: "2026-03-31",
        totalCostPaise: 3_100,
        renewedFromRecordId: complianceRecord.id,
      },
    };
    const report = await createService({ records: [complianceRecord, renewal] }).getReport();
    const oldSource = report.result.sources.find(item => item.sourceId === complianceRecord.id)!;
    const renewedSource = report.result.sources.find(item => item.sourceId === renewal.id)!;
    expect(oldSource.sourceAmountPaise).toBe(1_000);
    expect(oldSource.disposition).toBe("allocated");
    expect(oldSource.daily.reduce((sum,row)=>sum+row.amountPaise,0)).toBe(1_000);
    expect(oldSource.daily[0].date).toBe("2026-02-15");
    expect(oldSource.sourcePeriod?.to).toBe("2026-02-28");
    expect(renewedSource.sourceAmountPaise).toBe(3_100);
    expect(renewedSource.eligibleFrom).toBe("2026-03-01");
    expect(renewedSource.eligibleTo).toBe("2026-03-31");
    expect(renewedSource.daily).toHaveLength(31);
    expect(renewedSource.daily.every(item => item.amountPaise === 100)).toBe(true);
    const expectedMarchFirstTotal = report.result.sources.filter(source => source.disposition !== "pre_business_pool_summary")
      .reduce((sum, source) => sum + source.daily.filter(item => item.date === "2026-03-01")
        .reduce((dayTotal, item) => dayTotal + item.amountPaise, 0), 0);
    expect(report.result.daily.find(item => item.date === "2026-03-01")?.amountPaise).toBe(expectedMarchFirstTotal);
    expect(report.result.allocatedAmountPaise).toBe(10_000 + 3_100);
    expect(complianceRecord.data.totalCostPaise).toBe(1_000);
    expect(complianceRecord.data.validTo).toBe("2026-02-28");
  });
  it("stops EMI allocation at the settlement date and retains only historical paid-through cost", async () => {
    const report = await createService({ settlement: true }).getReport();
    const emiSources = report.result.sources.filter(item => item.sourceKind === "emi" &&
      item.disposition === "allocated" && (item.sourcePeriod?.from ?? "9999-12-31") >= "2026-02-15");
    expect(emiSources).toHaveLength(0);
    const pool = report.result.sources.find(item => item.sourceKind === "pre-business-pool");
    expect(pool?.sourceAmountPaise).toBe(6_900);
    expect(pool?.disposition).toBe("pre_business_pool_summary");
    expect(report.result.daily.find(item => item.date === "2026-02-15")?.amountPaise).toBeGreaterThan(0);
    expect(report.result.allocatedAmountPaise).toBe(6_900);
    expect(report.result.historicalAmountPaise).toBe(0);
  });
  it("preserves the outgoing schedule's open period exactly once after prepayment", async () => {
    const report = await createService().getReport();
    const pool = report.result.sources.find(item => item.sourceKind === "pre-business-pool");
    const current = report.result.sources.filter(item => item.sourceKind === "emi" && item.disposition === "allocated" &&
      (item.sourcePeriod?.from ?? "9999-12-31") >= "2026-02-15");
    expect(pool?.sourceAmountPaise).toBe(6_900);
    expect(report.result.sources.filter(item => item.sourceKind === "emi" && item.disposition === "allocated" &&
      (item.sourcePeriod?.from ?? "9999-12-31") < "2026-02-15")
      .map(item => item.sourceAmountPaise)).toEqual([3_100, 2_800]);
    expect(current.map(item => item.scheduleVersion)).toEqual([2]);
    expect(current.map(item => item.sourceAmountPaise)).toEqual([3_100]);
    expect(report.result.allocatedAmountPaise).toBe(10_000);
  });
  it("retains deterministic provenance once per unique input state across repeat reads", async () => {
    const records = new Map<string, any>();
    const repository = {
      async get(id: string) { return records.get(id); },
      async list() { return [...records.values()]; },
      async compareAndSet(id: string, expectedRevision: number | null, next: any) {
        if (expectedRevision === null ? records.has(id) : records.get(id)?.revision !== expectedRevision) return false;
        records.set(id, next);
        return true;
      },
    };
    const allocation = createService({}, repository);
    const first = await allocation.getReport();
    const replay = await allocation.getReport();
    expect(first.provenance).toBeDefined();
    expect(first.provenance).toEqual(replay.provenance);
    expect(records.size).toBe(1);
    expect([...records.values()][0].data.canonicalInputs).toContain("2026-02-15");
  });
  it("withholds complete pre-start Compliance sources while their overlap remains unresolved", async () => {
    const report = await createService({ overlap: true }).getReport();
    const compliance = report.result.sources.filter(item => item.sourceKind === "compliance");
    expect(compliance.every(item => item.disposition === "overlap_review_required" && item.daily.length === 0)).toBe(true);
    expect(report.result.withheldAmountPaise).toBe(2_000);
    expect(report.result.sources.find(item => item.sourceKind === "pre-business-pool")?.sourceAmountPaise).toBe(5_900);
  });
  it("fails closed if Business Start Date has not been configured", async () => {
    const service = createService();
    const missingSettings = new BusinessStartDateCostAllocationService(
      { async get() { return undefined; } } as never,
      { async getAllocationOverview() { return { records: [], overlaps: [] }; } } as never,
      { async list() { return []; } } as never,
      { async getScheduleHistory() { throw new Error("not_expected"); } } as never,
      { async list() { return []; } } as never,
    );
    void service;
    await expect(missingSettings.getReport()).rejects.toThrow("business_start_date_not_configured");
  });
});