import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { DexieRecordRepository } from "../packages/storage-browser/src/index";
import type { AtomicRecordMutation } from "../packages/core/src/repositories";
import type { RecordEnvelope } from "../packages/core/src/types";

const NOW = "2026-12-12T10:00:00.000Z";

function envelope(id: string, revision: number, value: string): RecordEnvelope<{ value: string }> {
  return {
    id,
    schemaVersion: 1,
    createdAt: NOW,
    updatedAt: NOW,
    source: "web",
    revision,
    data: { value },
  };
}

async function assertDexieBatchRollsBackAcrossReopen(
  label: string,
  mutations: readonly AtomicRecordMutation[],
): Promise<void> {
  const repository = new DexieRecordRepository();
  const originals = mutations
    .filter((mutation): mutation is typeof mutation & { expectedRevision: number } =>
      mutation.expectedRevision !== null,
    )
    .map(mutation => envelope(mutation.id, mutation.expectedRevision, "before-" + mutation.id));

  for (const original of originals) await repository.put(original);
  const table = browserDatabase.records as unknown as {
    bulkPut: (...args: unknown[]) => Promise<unknown>;
  };
  const originalBulkPut = table.bulkPut;
  let injected = false;
  table.bulkPut = async (...args: unknown[]) => {
    await originalBulkPut.apply(table, args);
    injected = true;
    throw new Error("injected_" + label + "_after_bulk_put");
  };

  try {
    await expect(repository.compareAndSetMany(mutations))
      .rejects.toThrow("injected_" + label + "_after_bulk_put");
    expect(injected).toBe(true);
  } finally {
    table.bulkPut = originalBulkPut;
  }

  for (const mutation of mutations) {
    expect(await repository.get(mutation.id)).toEqual(
      originals.find(original => original.id === mutation.id),
    );
  }

  await browserDatabase.close();
  await browserDatabase.open();
  const reopened = new DexieRecordRepository();
  for (const mutation of mutations) {
    expect(await reopened.get(mutation.id)).toEqual(
      originals.find(original => original.id === mutation.id),
    );
  }
}

describe("production Dexie atomic record batch rollback", () => {
  beforeEach(async () => {
    await browserDatabase.delete();
    await browserDatabase.open();
  });

  it("rolls back both records after the production bulk write throws", async () => {
    const first = envelope("feature:finance:loan:rollback-two", 2, "after-first");
    const second = envelope("feature:finance:payments:rollback-two", 1, "after-second");
    await assertDexieBatchRollsBackAcrossReopen("two_record", [
      { id: first.id, expectedRevision: 1, next: first },
      { id: second.id, expectedRevision: null, next: second },
    ]);
  });

  it("rolls back all three records for a prepayment-sized production batch", async () => {
    const loan = envelope("feature:finance:loan:rollback-three", 2, "after-loan");
    const ledger = envelope("feature:finance:payments:rollback-three", 1, "after-ledger");
    const state = envelope("feature:finance:prepayment:rollback-three", 1, "after-state");
    await assertDexieBatchRollsBackAcrossReopen("three_record", [
      { id: loan.id, expectedRevision: 1, next: loan },
      { id: ledger.id, expectedRevision: null, next: ledger },
      { id: state.id, expectedRevision: null, next: state },
    ]);
  });
});
