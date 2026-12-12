import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { DexieRecordRepository } from "../packages/storage-browser/src/index";
import { browserDatabase } from "../packages/storage-browser/src/database";
import type { RecordEnvelope } from "../packages/core/src/types";
import type { FinanceLoanRecordV1 } from "../packages/application/src/finance-loan-service";
import { FinanceLoanPaymentService } from "../packages/application/src/finance-loan-payment-service";
import { ComplianceOverlapReviewService } from "../packages/features/compliance";
import type { ComplianceRecordV1 } from "../packages/features/compliance";

const NOW = "2026-11-08T04:00:00.000Z";
const loanId = "feature:finance:loan:123e4567-e89b-42d3-a456-426614174000";
const ledgerId = "feature:finance:payments:123e4567-e89b-42d3-a456-426614174000";
const firstId = "feature:compliance:123e4567-e89b-42d3-a456-426614174000";
const secondId = "feature:compliance:123e4567-e89b-42d3-a456-426614174001";

const loanData = {
  schemaVersion: 1 as const, kind: "loan" as const,
  details: { loanName: "Test", lenderName: "Test lender", vehicleId: "feature:vehicle:MH01AB1234",
    principalPaise: 30000, annualInterestRateBasisPoints: 0, loanStartDate: "2026-10-01",
    tenureMonths: 3, firstEmiDate: "2026-11-01" },
  currentScheduleVersion: 1,
  scheduleVersions: [{
    version: 1, createdAt: "2026-10-01T00:00:00.000Z", effectiveDate: "2026-10-01",
    calculationId: "finance.loan-monthly-reducing-balance.v1" as const, calculationVersion: 1 as const,
    inputSchemaVersion: 1 as const, outputSchemaVersion: 1 as const,
    input: { principalPaise: 30000, annualInterestRateBasisPoints: 0, tenureMonths: 3,
      loanStartDate: "2026-10-01", firstEmiDate: "2026-11-01" },
    output: { rows: [
      { installmentNumber: 1, dueDate: "2026-11-01", installmentAmountPaise: 10000, closingPrincipalPaise: 20000 },
      { installmentNumber: 2, dueDate: "2026-12-01", installmentAmountPaise: 10000, closingPrincipalPaise: 10000 },
      { installmentNumber: 3, dueDate: "2027-01-01", installmentAmountPaise: 10000, closingPrincipalPaise: 0 },
    ] },
  }],
} as unknown as FinanceLoanRecordV1;

function loanEnvelope(): RecordEnvelope<FinanceLoanRecordV1> {
  return { id: loanId, schemaVersion: 1, createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z", source: "web", revision: 1, data: loanData };
}

async function injectAfterBulkPut<T>(operation: () => Promise<T>, marker: string): Promise<void> {
  const table = browserDatabase.records as unknown as { bulkPut: (...args: unknown[]) => Promise<unknown> };
  const original = table.bulkPut;
  table.bulkPut = async (...args: unknown[]) => {
    await original.apply(table, args);
    throw new Error(marker);
  };
  try {
    await expect(operation()).rejects.toThrow(marker);
  } finally {
    table.bulkPut = original;
  }
}

async function reopen(): Promise<DexieRecordRepository> {
  await browserDatabase.close();
  await browserDatabase.open();
  return new DexieRecordRepository();
}

describe("Finance production Dexie rollback", () => {
  beforeEach(async () => {
    await browserDatabase.delete();
    await browserDatabase.open();
  });

  it("rolls back payment loan and ledger revisions across reopen", async () => {
    const repository = new DexieRecordRepository();
    await repository.put(loanEnvelope());
    const service = new FinanceLoanPaymentService(repository, { get: id => repository.get<FinanceLoanRecordV1>(id) },
      () => NOW);
    await injectAfterBulkPut(() => service.record({
      id: "payment-dexie-rollback", commandId: "payment-dexie-rollback", loanId,
      businessDate: "2026-11-08", amountPaise: 15000, method: "upi",
      scheduleVersion: 1, source: "web", allocations: [],
    }), "injected_finance_payment_after_bulk_put");
    let reopened = await reopen();
    expect((await reopened.get<FinanceLoanRecordV1>(loanId))?.revision).toBe(1);
    expect(await reopened.get(ledgerId)).toBeUndefined();
  });

  it("rolls back reversal loan and ledger revisions across reopen", async () => {
    const repository = new DexieRecordRepository();
    await repository.put(loanEnvelope());
    const service = new FinanceLoanPaymentService(repository, { get: id => repository.get<FinanceLoanRecordV1>(id) },
      () => NOW);
    await service.record({ id: "payment-before-reversal", commandId: "payment-before-reversal", loanId,
      businessDate: "2026-11-08", amountPaise: 15000, method: "upi", scheduleVersion: 1,
      source: "web", allocations: [] });
    const beforeLoan = await repository.get<FinanceLoanRecordV1>(loanId);
    const beforeLedger = await repository.get(ledgerId);
    await injectAfterBulkPut(() => service.reverse({ id: "reversal-dexie-rollback",
      commandId: "reversal-dexie-rollback", loanId, paymentId: "payment-before-reversal",
      businessDate: "2026-11-09", reason: "rollback verification", source: "web" }),
    "injected_finance_reversal_after_bulk_put");
    const reopened = await reopen();
    expect(await reopened.get(loanId)).toEqual(beforeLoan);
    expect(await reopened.get(ledgerId)).toEqual(beforeLedger);
  });
});

describe("Compliance production Dexie rollback", () => {
  beforeEach(async () => {
    await browserDatabase.delete();
    await browserDatabase.open();
  });

  it("rolls back the review event and decision-chain head across reopen", async () => {
    const repository = new DexieRecordRepository();
    const timestamp = "2024-01-01T00:00:00.000Z";
    const source: ComplianceRecordV1 = { schemaVersion: 1, vehicleId: "feature:vehicle:MH01AB1234",
      complianceName: "Insurance", validFrom: "2024-01-01", validTo: "2024-01-15", totalCostPaise: 1500 };
    for (const [id, data] of [[firstId, source], [secondId, { ...source, validFrom: "2024-01-10",
      validTo: "2024-01-20", totalCostPaise: 2200 }]] as const) {
      await repository.put({ id, schemaVersion: 1, createdAt: timestamp, updatedAt: timestamp,
        source: "web", revision: 1, data });
    }
    const service = new ComplianceOverlapReviewService(repository,
      { async currentActor() { return { actorId: "admin-1", role: "admin" as const }; } },
      "web", () => "2024-01-21T12:00:00.000Z");
    await injectAfterBulkPut(() => service.recordDecision({
      uuid: "123e4567-e89b-42d3-a456-426614174010",
      firstRecordId: firstId, secondRecordId: secondId, from: "2024-01-10", to: "2024-01-15",
      decision: "confirmed", rationale: "Verify production adapter rollback.",
    }), "injected_compliance_review_after_bulk_put");
    let reopened = await reopen();
    expect(await reopened.list({} as never)).toHaveLength(2);
    expect(await service.list()).toHaveLength(0);
  });
});
