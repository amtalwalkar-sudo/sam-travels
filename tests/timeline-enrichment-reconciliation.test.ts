import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimelineEnrichmentQueue } from "../packages/features/timeline";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { DexieRecordRepository } from "../packages/storage-browser/src";
import type { DriverEvent } from "../packages/domain/src/driver-workflow";
import type { GpsFix } from "../packages/core/src/types";

function event(eventId: string): DriverEvent & Readonly<{ gps: GpsFix }> {
  return {
    eventId,
    command: { eventType: "trip_create", transitionAt: "2026-11-08T03:00:00.000Z" },
    gps: { latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 8, fixAt: "2026-11-08T03:00:00.000Z", provider: "gps" },
    committedAt: "2026-11-08T03:00:00.000Z",
    revision: 1,
  } as unknown as DriverEvent & Readonly<{ gps: GpsFix }>;
}

describe("Timeline enrichment source reconciliation", () => {
  beforeEach(async () => {
    await browserDatabase.delete();
    await browserDatabase.open();
  });
  afterEach(async () => {
    await browserDatabase.delete();
  });

  it("repairs an incomplete persisted event row from the authoritative committed timestamp and GPS fix", async () => {
    const records = new DexieRecordRepository();
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() },
      { provider: "geoapify", reverse: vi.fn(async () => "Mumbai") });
    const source = event("event-incomplete");
    const sourceGps = source.gps;
    if (!sourceGps) throw new Error("legacy_event_fixture_requires_gps");
    await records.put({
      id: "timeline-enrichment:event-incomplete", schemaVersion: 1,
      createdAt: "2026-11-08T03:00:00.000Z", updatedAt: "2026-11-08T03:00:00.000Z",
      source: "integration", revision: 1,
      data: {
        eventId: source.eventId, status: "pending", provider: "geoapify",
        createdAt: "", attempts: 0,
      } as unknown as import("../packages/features/timeline").TimelineEnrichmentRecord,
    });

    await expect(queue.enqueue([source])).resolves.toBe(1);
    expect(await records.get("timeline-enrichment:event-incomplete")).toMatchObject({
      revision: 2,
      data: {
        eventId: source.eventId,
        latitude: sourceGps.latitude,
        longitude: sourceGps.longitude,
        fixAt: sourceGps.fixAt,
        accuracyMeters: sourceGps.horizontalAccuracyM,
        gpsProvider: sourceGps.provider,
        createdAt: source.committedAt,
        captureStatus: "captured",
      },
    });
  });

  it("keeps future source-event time separate from persisted envelope lifecycle time", async () => {
    const records = new DexieRecordRepository();
    const now = Date.parse("2026-12-02T16:41:08.000Z");
    const source = { ...event("event-future-source"), committedAt: "2026-12-03T05:00:00+05:30" } as DriverEvent & Readonly<{ gps: GpsFix }>;
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() },
      { provider: "geoapify", reverse: vi.fn(async () => "Mumbai") }, () => now);

    await expect(queue.enqueue([source])).resolves.toBe(1);
    await queue.drain();

    const row = await records.get<import("../packages/features/timeline").TimelineEnrichmentRecord>("timeline-enrichment:event-future-source");
    expect(row?.createdAt).toBe(new Date(now).toISOString());
    expect(Date.parse(row!.updatedAt)).toBeGreaterThanOrEqual(Date.parse(row!.createdAt));
    expect(row?.data.createdAt).toBe(source.committedAt);
    expect(row?.data.status).toBe("resolved");
  });

  it("repairs incomplete source metadata without moving a future-dated envelope backwards", async () => {
    const records = new DexieRecordRepository();
    const source = { ...event("event-legacy-future"), committedAt: "2026-12-03T05:00:00+05:30" } as DriverEvent & Readonly<{ gps: GpsFix }>;
    const sourceGps = source.gps;
    if (!sourceGps) throw new Error("legacy_event_fixture_requires_gps");
    const envelopeAt = source.committedAt;
    await records.put({
      id: "timeline-enrichment:event-legacy-future", schemaVersion: 1,
      createdAt: envelopeAt, updatedAt: envelopeAt, source: "integration", revision: 1,
      data: {
        eventId: source.eventId, latitude: sourceGps.latitude, longitude: sourceGps.longitude,
        accuracyMeters: sourceGps.horizontalAccuracyM, fixAt: sourceGps.fixAt,
        captureStatus: "captured", status: "resolved",
        provider: "geoapify", label: "Mumbai", lookedUpAt: "2026-11-08T03:00:00.000Z",
        createdAt: source.committedAt, attempts: 1,
      } as unknown as import("../packages/features/timeline").TimelineEnrichmentRecord,
    });
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() },
      { provider: "geoapify", reverse: vi.fn(async () => "Mumbai") },
      () => Date.parse("2026-12-02T16:41:08.000Z"));

    await expect(queue.enqueue([source])).resolves.toBe(1);
    await queue.drain();
    const row = await records.get<import("../packages/features/timeline").TimelineEnrichmentRecord>("timeline-enrichment:event-legacy-future");
    expect(row?.createdAt).toBe(envelopeAt);
    expect(row?.updatedAt).toBe(envelopeAt);
    expect(row?.revision).toBe(2);
    expect(row?.data.status).toBe("resolved");
    expect(row?.data.gpsProvider).toBe(sourceGps.provider);
    expect(row?.data.label).toBe("Mumbai");
    await expect(queue.enqueue([source])).resolves.toBe(0);
    expect((await records.get("timeline-enrichment:event-legacy-future"))?.revision).toBe(2);
  });


  it("reconciles an existing enrichment row using verified sidecar GPS when the event has no inline GPS", async () => {
    const records = new DexieRecordRepository();
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() },
      { provider: "geoapify", reverse: vi.fn(async () => "Mumbai") });
    const source = { ...event("event-sidecar-gps"), gps: undefined } as unknown as DriverEvent;
    const gps = { latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 8,
      fixAt: "2026-11-08T03:00:00.000Z", provider: "gps" };
    await records.put({
      id: "location-evidence:driver_event:" + source.eventId, schemaVersion: 1,
      createdAt: source.committedAt, updatedAt: source.committedAt, source: "integration", revision: 1,
      data: { schemaVersion: 1, subjectType: "driver_event", subjectId: source.eventId,
        transitionAt: source.committedAt, status: "verified", gps,
        policyVersion: "location-evidence.v1", createdAt: source.committedAt,
        updatedAt: source.committedAt },
    });
    await records.put({
      id: "timeline-enrichment:" + source.eventId, schemaVersion: 1,
      createdAt: source.committedAt, updatedAt: source.committedAt, source: "integration", revision: 1,
      data: { eventId: source.eventId, status: "pending", provider: "geoapify",
        createdAt: "", attempts: 0 } as unknown as import("../packages/features/timeline").TimelineEnrichmentRecord,
    });

    await expect(queue.enqueue([source])).resolves.toBe(1);
    expect(await records.get("timeline-enrichment:" + source.eventId)).toMatchObject({
      revision: 2,
      data: { eventId: source.eventId, latitude: gps.latitude, longitude: gps.longitude,
        accuracyMeters: gps.horizontalAccuracyM, fixAt: gps.fixAt, gpsProvider: gps.provider,
        captureStatus: "captured" },
    });
  });

});
