import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimelineEnrichmentQueue } from "../packages/features/timeline";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { DexieRecordRepository } from "../packages/storage-browser/src";
import type { DriverEvent } from "../packages/domain/src/driver-workflow";

describe("Timeline enrichment due ordering", () => {
  beforeEach(async () => {
    await browserDatabase.delete();
    await browserDatabase.open();
  });
  afterEach(async () => {
    await browserDatabase.delete();
  });

  it("drains the oldest due enrichment first with stable event-id tie breaking", async () => {
    const records = new DexieRecordRepository();
    const now = Date.parse("2026-11-08T03:10:00.000Z");
    const reverse = vi.fn(async (latitude: number) => `label-${latitude.toFixed(3)}`);
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() },
      { provider: "geoapify", reverse }, () => now);
    const rows = [
      { id: "z-late", at: "2026-11-08T03:05:00.000Z", latitude: 19.081 },
      { id: "m-middle", at: "2026-11-08T03:03:00.000Z", latitude: 19.082 },
      { id: "b-tie", at: "2026-11-08T03:02:00.000Z", latitude: 19.083 },
      { id: "a-tie", at: "2026-11-08T03:02:00.000Z", latitude: 19.084 },
      { id: "c-early", at: "2026-11-08T03:01:00.000Z", latitude: 19.085 },
      { id: "d-last", at: "2026-11-08T03:06:00.000Z", latitude: 19.086 },
    ];
    const events = rows.map(row => {
      const source = {
        eventId: row.id,
        command: { eventType: "trip_create", transitionAt: row.at },
        gps: { latitude: row.latitude, longitude: 72.8777, horizontalAccuracyM: 8, fixAt: row.at, provider: "gps" },
        committedAt: row.at,
        revision: 1,
      };
      return source as unknown as DriverEvent;
    });
    await queue.enqueue(events);
    const drained = await queue.drain(5);
    expect(Object.keys(drained)).toEqual(["c-early", "a-tie", "b-tie", "m-middle", "z-late"]);
    expect(reverse.mock.calls.map(([latitude]) => latitude)).toEqual([19.085, 19.084, 19.083, 19.082, 19.081]);
    expect(await records.get("timeline-enrichment:d-last")).toMatchObject({ data: { status: "pending" } });
  });
});
