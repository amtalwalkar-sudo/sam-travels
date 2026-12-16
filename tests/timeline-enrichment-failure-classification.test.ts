import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimelineEnrichmentQueue, TimelineGeocodingFailure } from "../packages/features/timeline";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { DexieRecordRepository } from "../packages/storage-browser/src";
import type { DriverEvent } from "../packages/domain/src/driver-workflow";

function event(eventId: string): DriverEvent {
  return {
    eventId,
    command: { eventType: "trip_create", transitionAt: "2026-11-08T03:00:00.000Z" },
    gps: { latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 8,
      fixAt: "2026-11-08T03:00:00.000Z", provider: "gps" },
    committedAt: "2026-11-08T03:00:00.000Z",
    revision: 1,
  } as unknown as DriverEvent;
}

describe("durable Timeline enrichment failure classification", () => {
  beforeEach(async () => {
    await browserDatabase.delete();
    await browserDatabase.open();
  });
  afterEach(async () => {
    await browserDatabase.delete();
  });

  it("parks permanent provider configuration failures without scheduling repeated retries", async () => {
    const records = new DexieRecordRepository();
    const now = Date.parse("2026-11-08T03:00:00.000Z");
    const reverse = vi.fn(async () => {
      throw new TimelineGeocodingFailure("authentication_or_configuration", false);
    });
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() },
      { provider: "geoapify", reverse }, () => now);
    await queue.enqueue([event("event-config")]);
    await queue.drain();
    expect(await records.get("timeline-enrichment:event-config")).toMatchObject({
      data: { status: "failed", attempts: 1, lastFailure: "authentication_or_configuration" },
    });
    expect(await queue.nextWakeAt()).toBeUndefined();
    await queue.drain();
    expect(reverse).toHaveBeenCalledTimes(1);
  });
});
