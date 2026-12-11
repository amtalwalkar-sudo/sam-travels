import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimelineEnrichmentQueue } from "../packages/features/timeline";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { DexieRecordRepository } from "../packages/storage-browser/src";
import type { DriverEvent } from "../packages/domain/src/driver-workflow";
import { DRIVER_EVENT_TYPES } from "../packages/core/src/commands";

function event(eventId: string, eventType: string = "trip_create"): DriverEvent {
  return {
    eventId,
    command: { eventType, transitionAt: "2026-11-08T03:00:00.000Z" },
    gps: { latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 8, fixAt: "2026-11-08T03:00:00.000Z", provider: "gps" },
    committedAt: "2026-11-08T03:00:00.000Z",
    revision: 1,
  } as unknown as DriverEvent;
}

describe("durable Timeline enrichment queue", () => {
  beforeEach(async () => {
    await browserDatabase.delete();
    await browserDatabase.open();
  });
  afterEach(async () => {
    await browserDatabase.delete();
  });

  it("persists consented work separately and leaves the original event untouched", async () => {
    const records = new DexieRecordRepository();
    const reverse = vi.fn(async () => "Andheri, Mumbai");
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() }, { provider: "geoapify", reverse });
    const source = event("event-1");
    await browserDatabase.driverEvents.put(source);
    const sourceBefore = JSON.stringify(await browserDatabase.driverEvents.get("event-1"));

    await queue.enqueue([source]);
    await queue.enqueue([source]);

    expect(JSON.stringify(await browserDatabase.driverEvents.get("event-1"))).toBe(sourceBefore);
    expect(await records.get("timeline-enrichment:event-1")).toMatchObject({
      id: "timeline-enrichment:event-1",
      data: { eventId: "event-1", status: "pending", latitude: 19.076, longitude: 72.8777 },
    });
    expect(reverse).not.toHaveBeenCalled();
  });


  it("does not create Timeline enrichment for a new 04:00 rotation without GPS", async () => {
    const records = new DexieRecordRepository();
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() },
      { provider: "geoapify", reverse: vi.fn(async () => "Mumbai") });
    const rotation = { ...event("rotation-without-gps", "shift_rotate"), gps: undefined, evidenceStatus: undefined };
    await expect(queue.enqueue([rotation])).resolves.toBe(0);
    expect(await records.get("timeline-enrichment:rotation-without-gps")).toBeUndefined();
  });

  it("enqueues GPS-bearing Work events and preserves legacy rotation evidence", async () => {
    const records = new DexieRecordRepository();
    const reverse = vi.fn(async () => "Mumbai");
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() },
      { provider: "geoapify", reverse });
    const eventTypes = [
      "shift_start", "shift_end", "shift_rotate", "trip_create", "start_ride", "end_ride", "cancel_ride",
      "trip_start", "trip_end", "ride_cancel", "trip_completed",
    ];
    const nativeSource = readFileSync(new URL(
      "../android/app/src/main/java/in/samtravels/app/TimelineEnrichmentStore.kt", import.meta.url,
    ), "utf8");
    const nativeEligible = nativeSource.match(/val eligible = setOf\(([\s\S]*?)\)/)?.[1] ?? "";
    const nativeTypes = [...nativeEligible.matchAll(/"([^"]+)"/g)].map(match => match[1]).sort();
    expect(nativeTypes).toEqual([...eventTypes].sort());
    expect([...DRIVER_EVENT_TYPES].every(type => eventTypes.includes(type))).toBe(true);
    const events = eventTypes.map(type => event("location-source-" + type, type));
    await expect(queue.enqueue(events)).resolves.toBe(eventTypes.length);
    for (const type of eventTypes) {
      expect(await records.get("timeline-enrichment:location-source-" + type)).toMatchObject({
        data: { eventId: "location-source-" + type, status: "pending", captureStatus: "captured", createdAt: "2026-11-08T03:00:00.000Z" },
      });
    }
    expect(reverse).not.toHaveBeenCalled();
    await expect(queue.enqueue(events)).resolves.toBe(0);
  });


  it("keeps offline work after a transport failure and drains it on a later connectivity event", async () => {
    const records = new DexieRecordRepository();
    let now = Date.parse("2026-11-08T03:00:00.000Z");
    let online = false;
    const reverse = vi.fn(async () => {
      if (!online) throw new TypeError("Failed to fetch");
      return "Andheri, Mumbai";
    });
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() }, { provider: "geoapify", reverse }, () => now);
    await queue.enqueue([event("event-2")]);

    await queue.drain();
    expect(reverse).toHaveBeenCalledTimes(1);
    expect(await queue.locations(["event-2"])).toMatchObject({ "event-2": { status: "unavailable" } });
    expect(await records.get("timeline-enrichment:event-2")).toMatchObject({
      data: { status: "retry_wait", attempts: 1, nextAttemptAt: "2026-11-08T03:00:30.000Z" },
    });

    online = true;
    now += 31_000;
    await queue.drain();
    expect(reverse).toHaveBeenCalledTimes(2);
    expect(await queue.locations(["event-2"])).toMatchObject({
      "event-2": { status: "resolved", label: "Andheri, Mumbai", provider: "geoapify" },
    });
  });

  it("stores transient failures with a retry time and does not drop the task", async () => {
    const records = new DexieRecordRepository();
    const now = Date.parse("2026-11-08T03:00:00.000Z");
    const reverse = vi.fn(async () => { throw new Error("proxy unavailable"); });
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() }, { provider: "geoapify", reverse }, () => now);
    await queue.enqueue([event("event-3")]);
    await queue.drain();

    expect(await records.get("timeline-enrichment:event-3")).toMatchObject({
      data: { status: "retry_wait", attempts: 1, nextAttemptAt: "2026-11-08T03:00:30.000Z" },
    });
  });
  it("recovers pending enrichment after IndexedDB is reopened", async () => {
    const records = new DexieRecordRepository();
    const reverse = vi.fn(async () => "Mumbai");
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() }, { provider: "geoapify", reverse });
    await queue.enqueue([event("event-restart")]);
    await browserDatabase.close();
    await browserDatabase.open();

    const recovered = new TimelineEnrichmentQueue(
      new DexieRecordRepository(),
      { run: operation => operation() },
      { provider: "geoapify", reverse },
    );
    expect(await recovered.locations(["event-restart"])).toMatchObject({
      "event-restart": { status: "pending" },
    });
    await recovered.drain();
    expect(await recovered.locations(["event-restart"])).toMatchObject({
      "event-restart": { status: "resolved", label: "Mumbai" },
    });
  });

  it("reuses a fresh resolved coordinate label for another event", async () => {
    const records = new DexieRecordRepository();
    const reverse = vi.fn(async () => "Andheri, Mumbai");
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() }, { provider: "geoapify", reverse });
    await queue.enqueue([event("event-cache-a")]);
    await queue.drain();
    await queue.enqueue([event("event-cache-b")]);

    expect(await queue.locations(["event-cache-b"])).toMatchObject({
      "event-cache-b": { status: "resolved", label: "Andheri, Mumbai" },
    });
    await queue.drain();
    expect(reverse).toHaveBeenCalledTimes(1);
  });







  it("keeps Fuel purchase durable while its independent GPS evidence fails and retries", async () => {
    const records = new DexieRecordRepository();
    const purchaseId = "feature:business-expenses:fuel:123e4567-e89b-42d3-a456-426614174062";
    const eventId = "fuel:" + purchaseId;
    const transitionAt = "2026-11-14T20:00:00.000Z";
    let now = Date.parse(transitionAt) + 1_000;
    const purchase = {
      id: purchaseId, schemaVersion: 1, createdAt: transitionAt, updatedAt: transitionAt,
      source: "web" as const, revision: 1,
      data: { schemaVersion: 1, kind: "fuel_purchase", id: purchaseId, revision: 1,
        businessDate: "2026-11-15", occurredAt: transitionAt, vehicleId: "vehicle-1",
        odometerKm: 12345, pricePaisePerKg: 8250, amountPaise: 82500, partialRefill: false },
    };
    await records.put(purchase);
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() },
      { provider: "geoapify", reverse: vi.fn(async () => undefined) }, () => now);

    await queue.beginFuelLocationCapture(eventId);
    expect(await records.get("location-evidence:fuel_entry:" + eventId)).toMatchObject({
      data: { subjectType: "fuel_entry", subjectId: eventId, status: "pending" },
    });
    await queue.recordFuelLocationCapture({
      eventId, captureTiming: "late",
      outcome: { status: "permission_denied", reason: "permission_denied" },
    });
    expect(await records.get("location-evidence:fuel_entry:" + eventId)).toMatchObject({
      data: { status: "failed", reason: "permission_denied" },
    });
    expect(await records.get(purchaseId)).toEqual(purchase);

    now += 1_000;
    await expect(queue.prepareFuelLocationCaptureRetry(eventId)).resolves.toBe(true);
    expect(await records.get("location-evidence:fuel_entry:" + eventId)).toMatchObject({
      data: { status: "pending" },
    });
    await queue.recordFuelLocationCapture({
      eventId, captureTiming: "late",
      outcome: { status: "captured", latitude: 19.076, longitude: 72.8777,
        accuracyMeters: 12.5, fixAt: new Date(now).toISOString(), gpsProvider: "device" },
    });
    expect(await records.get("location-evidence:fuel_entry:" + eventId)).toMatchObject({
      data: { status: "verified", gps: { latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 12.5 } },
    });
    expect(await records.get(purchaseId)).toEqual(purchase);
  });

  it("recovers a purchase with an atomic pending evidence task into resumable native GPS work", async () => {
    const records = new DexieRecordRepository();
    const purchaseId = "feature:business-expenses:fuel:123e4567-e89b-42d3-a456-426614174061";
    const eventId = "fuel:" + purchaseId;
    await records.put({
      id: purchaseId, schemaVersion: 1, createdAt: "2026-11-14T20:00:00.000Z",
      updatedAt: "2026-11-14T20:00:00.000Z", source: "web", revision: 1,
      data: { schemaVersion: 1, kind: "fuel_purchase", id: purchaseId, revision: 1,
        businessDate: "2026-11-15", occurredAt: "2026-11-14T20:00:00.000Z",
        vehicleId: "vehicle-1", odometerKm: 12345, pricePaisePerKg: 8250,
        amountPaise: 82500, partialRefill: false },
    });
    await records.put({
      id: "location-evidence:fuel_entry:" + eventId, schemaVersion: 1,
      createdAt: "2026-11-14T20:00:00.000Z", updatedAt: "2026-11-14T20:00:00.000Z",
      source: "integration", revision: 1,
      data: { schemaVersion: 1, subjectType: "fuel_entry", subjectId: eventId,
        transitionAt: "2026-11-14T20:00:00.000Z", status: "pending",
        policyVersion: "location-evidence.v1", createdAt: "2026-11-14T20:00:00.000Z",
        updatedAt: "2026-11-14T20:00:00.000Z" },
    });
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() },
      { provider: "geoapify", reverse: vi.fn(async () => undefined) });
    await expect(queue.recoverInterruptedFuelLocationCaptures(true)).resolves.toBe(1);
    expect(await records.get("timeline-enrichment:" + eventId)).toMatchObject({
      revision: 1, data: { status: "capture_pending", captureStatus: "pending" },
    });
    expect(await records.get("location-evidence:fuel_entry:" + eventId)).toMatchObject({
      data: { subjectType: "fuel_entry", subjectId: eventId, status: "pending",
        transitionAt: "2026-11-14T20:00:00.000Z" },
    });
  });

  it("does not backfill historical imported Fuel purchases without a live evidence task", async () => {
    const records = new DexieRecordRepository();
    const purchaseId = "feature:business-expenses:fuel:123e4567-e89b-42d3-a456-426614174060";
    await records.put({
      id: purchaseId, schemaVersion: 1, createdAt: "2026-10-01T00:00:00.000Z",
      updatedAt: "2026-10-01T00:00:00.000Z", source: "import", revision: 1,
      data: { schemaVersion: 1, kind: "fuel_purchase", id: purchaseId, revision: 1,
        businessDate: "2026-10-01", occurredAt: "2026-10-01T00:00:00.000Z",
        vehicleId: "vehicle-1", odometerKm: 12345, pricePaisePerKg: 8250,
        amountPaise: 82500, partialRefill: false },
    });
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() },
      { provider: "geoapify", reverse: vi.fn(async () => undefined) });
    const eventId = "fuel:" + purchaseId;
    await expect(queue.recoverInterruptedFuelLocationCaptures(true)).resolves.toBe(0);
    expect(await records.get("timeline-enrichment:" + eventId)).toBeUndefined();
    expect(await records.get("location-evidence:fuel_entry:" + eventId)).toBeUndefined();
    expect(await records.get(purchaseId)).toBeDefined();
  });

});
