import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { DexieRecordRepository } from "../packages/storage-browser/src/index";
import { browserDatabase } from "../packages/storage-browser/src/database";
import type { RecordEnvelope } from "../packages/core/src/types";
import type { FinanceLoanRecordV1 } from "../packages/application/src/finance-loan-service";
import { FinanceLoanPaymentService } from "../packages/application/src/finance-loan-payment-service";
import { FinanceLoanSettlementService } from "../packages/application/src/finance-loan-settlement-service";
import {
  FinanceLoanPrepaymentService, FINANCE_LOAN_PREPAYMENT_RECORD_PREFIX,
} from "../packages/application/src/finance-loan-prepayment-service";
import {
  createLoanScheduleVersion, assertFinanceLoanPrepaymentStateV1, createLoanPrepaymentRevisionV1,
} from "../packages/features/finance";

const loanId = "feature:finance:loan:123e4567-e89b-42d3-a456-426614174000";
const ledgerId = "feature:finance:payments:123e4567-e89b-42d3-a456-426614174000";
const stateId = FINANCE_LOAN_PREPAYMENT_RECORD_PREFIX + "123e4567-e89b-42d3-a456-426614174000";
const NOW = "2026-11-08T04:00:00.000Z";
const adminAuthor = async () => ({ personId: "finance-admin-1", role: "admin" as const });

const settlementLoanData = {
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

function envelope(data: FinanceLoanRecordV1): RecordEnvelope<FinanceLoanRecordV1> {
  return { id: loanId, schemaVersion: 1, createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z", source: "web", revision: 1, data };
}

async function injectAfterBulkPut(operation: () => Promise<unknown>, marker: string): Promise<void> {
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

describe("Finance settlement and prepayment production Dexie rollback", () => {
  beforeEach(async () => {
    await browserDatabase.delete();
    await browserDatabase.open();
  });

  it("rolls back the settlement ledger append and Loan close together across reopen", async () => {
    const repository = new DexieRecordRepository();
    await repository.put(envelope(settlementLoanData));
    const loans = { async get(id: string) { return id === loanId ? repository.get<FinanceLoanRecordV1>(id) : undefined; } };
    const schedules = {
      async getScheduleRows() { return undefined; },
      async getScheduleVersionForDate(_id: string, date: string) { return date === "2026-11-01" ? 1 : undefined; },
    };
    const payments = new FinanceLoanPaymentService(repository, loans, () => NOW, schedules, adminAuthor);
    await payments.record({ id: "settlement-prerequisite", commandId: "settlement-prerequisite",
      loanId, businessDate: "2026-11-01", amountPaise: 10000, method: "upi", scheduleVersion: 1,
      source: "web", allocations: [{ installmentNumber: 1, amountPaise: 10000 }] });
    const settlement = new FinanceLoanSettlementService(repository, loans, schedules, () => NOW, adminAuthor);
    const preview = await settlement.preview({ loanId, businessDate: "2026-11-01" });
    const beforeLoan = await repository.get(loanId);
    const beforeLedger = await repository.get(ledgerId);
    await injectAfterBulkPut(() => settlement.commit({
      id: "settlement-dexie-rollback", commandId: "settlement-dexie-rollback", loanId,
      businessDate: "2026-11-01", method: "bank_transfer", source: "web", preview,
    }), "injected_finance_settlement_after_bulk_put");
    const reopened = await reopen();
    expect(await reopened.get(loanId)).toEqual(beforeLoan);
    expect(await reopened.get(ledgerId)).toEqual(beforeLedger);
    expect((await reopened.get<FinanceLoanRecordV1>(loanId))?.data.lifecycleState).not.toBe("closed");
  });

  it("rolls back all three prepayment records together across reopen", async () => {
    const repository = new DexieRecordRepository();
    const details = { loanName: "Vehicle loan", lenderName: "Example lender",
      vehicleId: "feature:vehicle:MH01AB1234", principalPaise: 10_000_000,
      annualInterestRateBasisPoints: 1200, loanStartDate: "2026-01-10",
      tenureMonths: 12, firstEmiDate: "2026-02-01" };
    const schedule = createLoanScheduleVersion(1, details, "2026-01-10T10:00:00.000Z");
    const data = { schemaVersion: 1 as const, kind: "loan" as const, details,
      currentScheduleVersion: 1, scheduleVersions: [schedule] as unknown as FinanceLoanRecordV1["scheduleVersions"] };
    await repository.put({ ...envelope(data), createdAt: "2026-01-10T10:00:00.000Z", updatedAt: "2026-01-10T10:00:00.000Z" });
    const loans = { async get(id: string) { return id === loanId ? repository.get<FinanceLoanRecordV1>(id) : undefined; } };
    const service = new FinanceLoanPrepaymentService(repository, loans,
      (value, loan, id) => assertFinanceLoanPrepaymentStateV1(value, loan, id),
      createLoanPrepaymentRevisionV1, () => "2026-01-20T10:00:00.000Z", adminAuthor);
    const preview = await service.preview({ loanId, commandId: "prepayment-dexie-rollback",
      businessDate: "2026-01-20", amountPaise: 500_000, mode: "reduce_tenure", source: "web" });
    const beforeLoan = await repository.get(loanId);
    expect(await repository.get(ledgerId)).toBeUndefined();
    expect(await repository.get(stateId)).toBeUndefined();
    await injectAfterBulkPut(() => service.commit({ preview, source: "web" }),
      "injected_finance_prepayment_after_bulk_put");
    const reopened = await reopen();
    expect(await reopened.get(loanId)).toEqual(beforeLoan);
    expect(await reopened.get(ledgerId)).toBeUndefined();
    expect(await reopened.get(stateId)).toBeUndefined();
  });
});
