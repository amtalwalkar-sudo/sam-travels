import "fake-indexeddb/auto";
import { beforeEach, describe, it, expect } from "vitest";
import { FeatureLifecycleCoordinator } from "../packages/application/src/feature-lifecycle-coordinator";
import { registerFeatures } from "../packages/core/src/features";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { DexieRecordRepository } from "../packages/storage-browser/src";

describe("browser IndexedDB repository", () => {
  beforeEach(async () => {
    await browserDatabase.delete();
    await browserDatabase.open();
  });

  it("persists and retrieves versioned records", async () => {
    const repo = new DexieRecordRepository(), now = new Date().toISOString();
    const record = { id: "feature:sample:record-1", schemaVersion: 1, createdAt: now, updatedAt: now, source: "web" as const, revision: 1, data: { label: "test" } };
    await repo.put(record);
    expect(await repo.get(record.id)).toEqual(record);
    expect(await repo.list()).toHaveLength(1);
    await expect(repo.remove(record.id)).rejects.toThrow("record_delete_forbidden");
    expect(await repo.get(record.id)).toEqual(record);

    const workingCopy = { ...record, id: "__sam_travels_form_working_copy__:test:one" };
    await repo.put(workingCopy);
    await repo.remove(workingCopy.id);
    expect(await repo.get(workingCopy.id)).toBeUndefined();
  });

  it("does not persist an app-level network enablement policy", async () => {
    const repo = new DexieRecordRepository();
    expect("getNetworkEnabled" in repo).toBe(false);
    expect("setNetworkEnabled" in repo).toBe(false);
    expect(await repo.get("network-policy")).toBeUndefined();
  });

  it("performs atomic revision compare-and-set in IndexedDB", async () => {
    const repo = new DexieRecordRepository(), now = new Date().toISOString();
    const initial = { id: "cas", schemaVersion: 1, createdAt: now, updatedAt: now, source: "web" as const, revision: 1, data: { value: 1 } };
    const next = { ...initial, revision: 2, data: { value: 2 } };
    expect(await repo.compareAndSet("cas", null, initial)).toBe(true);
    expect(await repo.compareAndSet("cas", null, next)).toBe(false);
    expect(await repo.compareAndSet("cas", 1, next)).toBe(true);
    expect((await repo.get("cas"))?.revision).toBe(2);
    expect(await repo.compareAndSet("cas", 1, { ...next, revision: 3 })).toBe(false);
  });

  it("persists lifecycle transitions through the authoritative IndexedDB repository", async () => {
    const repository = new DexieRecordRepository();
    const firstProcess = new FeatureLifecycleCoordinator(repository, registerFeatures());
    await firstProcess.transition("performance", "disable");
    await firstProcess.transition("logbook", "disable");

    const reloadedProcess = new FeatureLifecycleCoordinator(new DexieRecordRepository(), registerFeatures());
    const states = await reloadedProcess.list();
    expect(states.get("logbook")?.state).toBe("disabled");
    expect(states.get("performance")?.state).toBe("disabled");
    expect((await repository.get("platform:feature-lifecycle"))?.revision).toBe(2);
  });
  it("commits a multi-record revision batch atomically in IndexedDB", async () => {
    const repo = new DexieRecordRepository(), now = new Date().toISOString();
    const first = { id: "finance-loan", schemaVersion: 1, createdAt: now, updatedAt: now, source: "web" as const, revision: 1, data: { value: 1 } };
    const ledger = { id: "finance-payments", schemaVersion: 1, createdAt: now, updatedAt: now, source: "web" as const, revision: 1, data: { value: 1 } };
    expect(await repo.compareAndSetMany([
      { id: first.id, expectedRevision: null, next: first },
      { id: ledger.id, expectedRevision: null, next: ledger },
    ])).toBe(true);
    const firstNext = { ...first, revision: 2, data: { value: 2 } };
    const ledgerNext = { ...ledger, revision: 2, data: { value: 2 } };
    expect(await repo.compareAndSetMany([
      { id: first.id, expectedRevision: 1, next: firstNext },
      { id: ledger.id, expectedRevision: 0, next: ledgerNext },
    ])).toBe(false);
    expect((await repo.get(first.id))?.revision).toBe(1);
    expect((await repo.get(ledger.id))?.revision).toBe(1);
    expect(await repo.compareAndSetMany([
      { id: first.id, expectedRevision: 1, next: firstNext },
      { id: ledger.id, expectedRevision: 1, next: ledgerNext },
    ])).toBe(true);
    expect((await repo.get(first.id))?.revision).toBe(2);
    expect((await repo.get(ledger.id))?.revision).toBe(2);
  });

  it("rejects duplicate identities in an atomic revision batch", async () => {
    const repo = new DexieRecordRepository(), now = new Date().toISOString();
    const record = { id: "duplicate", schemaVersion: 1, createdAt: now, updatedAt: now, source: "web" as const, revision: 1, data: { value: 1 } };
    await expect(repo.compareAndSetMany([
      { id: record.id, expectedRevision: null, next: record },
      { id: record.id, expectedRevision: null, next: record },
    ])).rejects.toThrow("atomic_record_batch_invalid");
    expect(await repo.get(record.id)).toBeUndefined();
  });

});
