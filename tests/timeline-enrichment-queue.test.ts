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


  it("enqueues every current Work location-event type with its own GPS evidence", async () => {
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

  it("queues Fuel Entry GPS evidence under a durable fuel-scoped enrichment identity", async () => {
    const records = new DexieRecordRepository();
    const reverse = vi.fn(async () => "Andheri, Mumbai, Maharashtra, India");
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() }, { provider: "geoapify", reverse });
    const fuelEvent = {
      ...event("fuel:feature:business-expenses:fuel:123e4567-e89b-42d3-a456-426614174000"),
      command: { eventType: "trip_completed", transitionAt: "2026-11-14T20:00:00.000Z" },
    } as unknown as DriverEvent;
    await queue.enqueue([fuelEvent]);
    expect(await records.get("timeline-enrichment:fuel:feature:business-expenses:fuel:123e4567-e89b-42d3-a456-426614174000"))
      .toMatchObject({ data: { status: "pending", eventId: fuelEvent.eventId } });
    await queue.drain();
    expect(await queue.locations([fuelEvent.eventId])).toMatchObject({
      [fuelEvent.eventId]: { status: "resolved", label: "Andheri, Mumbai, Maharashtra, India" },
    });
    expect(reverse).toHaveBeenCalledTimes(1);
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


  it("accepts Fuel GPS evidence only when it matches the purchase event time", async () => {
    const records = new DexieRecordRepository();
    const reverse = vi.fn(async () => "Andheri, Mumbai");
    const transitionAt = "2026-11-14T20:00:00.000Z";
    const now = Date.parse("2026-11-14T20:00:02.000Z");
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() },
      { provider: "geoapify", reverse }, () => now);
    const purchaseId = "feature:business-expenses:fuel:123e4567-e89b-42d3-a456-426614174050";
    const eventId = "fuel:" + purchaseId;
    await records.put({
      id: purchaseId, schemaVersion: 1, createdAt: transitionAt, updatedAt: transitionAt,
      source: "web", revision: 1,
      data: { schemaVersion: 1, kind: "fuel_purchase", id: purchaseId, revision: 1,
        businessDate: "2026-11-15", occurredAt: transitionAt, vehicleId: "vehicle-1",
        odometerKm: 12345, pricePaisePerKg: 8250, amountPaise: 82500, partialRefill: false },
    });
    await queue.beginFuelLocationCapture(eventId);
    expect(await records.get("timeline-enrichment:" + eventId)).toMatchObject({
      data: { status: "capture_pending", captureStatus: "pending", eventId, transitionAt },
    });
    expect(await records.get("location-evidence:fuel_entry:" + eventId)).toMatchObject({
      data: { subjectType: "fuel_entry", subjectId: eventId, status: "pending", transitionAt },
    });
    await queue.recordFuelLocationCapture({
      eventId, captureTiming: "submission_event",
      outcome: { status: "captured", latitude: 19.076, longitude: 72.8777,
        accuracyMeters: 12.5, fixAt: "2026-11-14T20:00:02.000Z", gpsProvider: "device" },
    });
    expect(await records.get("timeline-enrichment:" + eventId)).toMatchObject({
      data: { eventId, status: "pending", captureStatus: "captured", captureTiming: "submission_event",
        capturePolicyVersion: "location-evidence.v1", transitionAt,
        latitude: 19.076, longitude: 72.8777, accuracyMeters: 12.5,
        fixAt: "2026-11-14T20:00:02.000Z", gpsProvider: "device" },
    });
    expect(await records.get("location-evidence:fuel_entry:" + eventId)).toMatchObject({
      data: { subjectType: "fuel_entry", subjectId: eventId, status: "verified",
        gps: { latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 12.5 } },
    });
    await queue.drain();
    expect(await records.get("timeline-enrichment:" + eventId)).toMatchObject({
      data: { status: "resolved", captureStatus: "captured", captureTiming: "submission_event",
        accuracyMeters: 12.5, fixAt: "2026-11-14T20:00:02.000Z" },
    });
    expect(reverse).toHaveBeenCalledTimes(1);
  });

  it("rejects a fresh Fuel GPS fix when it is late for the purchase event", async () => {
    const records = new DexieRecordRepository();
    const transitionAt = "2026-11-14T20:00:00.000Z";
    const now = Date.parse("2026-11-14T20:00:40.000Z");
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() },
      { provider: "geoapify", reverse: vi.fn(async () => "must not run") }, () => now);
    const purchaseId = "feature:business-expenses:fuel:123e4567-e89b-42d3-a456-426614174051";
    const eventId = "fuel:" + purchaseId;
    await records.put({
      id: purchaseId, schemaVersion: 1, createdAt: transitionAt, updatedAt: transitionAt,
      source: "web", revision: 1,
      data: { schemaVersion: 1, kind: "fuel_purchase", id: purchaseId, revision: 1,
        businessDate: "2026-11-15", occurredAt: transitionAt, vehicleId: "vehicle-1",
        odometerKm: 12345, pricePaisePerKg: 8250, amountPaise: 82500, partialRefill: false },
    });
    await queue.beginFuelLocationCapture(eventId);
    await queue.recordFuelLocationCapture({
      eventId, captureTiming: "late",
      outcome: { status: "captured", latitude: 19.076, longitude: 72.8777,
        accuracyMeters: 12.5, fixAt: "2026-11-14T20:00:00.000Z", gpsProvider: "device" },
    });
    expect(await records.get("timeline-enrichment:" + eventId)).toMatchObject({
      data: { status: "capture_unavailable", captureStatus: "unavailable",
        captureTiming: "late", captureReason: "fix_outside_30s_window" },
    });
    expect(await records.get("location-evidence:fuel_entry:" + eventId)).toMatchObject({
      data: { status: "failed", reason: "fix_outside_30s_window" },
    });
    expect(await queue.prepareFuelLocationCaptureRetry(eventId)).toBe(false);
  });

  it("recovers a Fuel GPS capture interrupted by WebView or process recreation", async () => {
    const records = new DexieRecordRepository();
    const reverse = vi.fn(async () => "must not run");
    const eventId = "fuel:feature:business-expenses:fuel:123e4567-e89b-42d3-a456-426614174052";
    const firstSession = new TimelineEnrichmentQueue(
      records, { run: operation => operation() }, { provider: "geoapify", reverse },
    );
    await firstSession.beginFuelLocationCapture(eventId);

    const restartedSession = new TimelineEnrichmentQueue(
      new DexieRecordRepository(), { run: operation => operation() }, { provider: "geoapify", reverse },
    );
    await expect(restartedSession.recoverInterruptedFuelLocationCaptures()).resolves.toBe(1);
    expect(await records.get("timeline-enrichment:" + eventId)).toMatchObject({
      data: {
        status: "capture_unavailable",
        captureStatus: "unavailable",
        captureReason: "capture_interrupted",
      },
      revision: 2,
    });
    expect(await records.get("location-evidence:fuel_entry:" + eventId)).toMatchObject({
      data: { status: "failed", reason: "capture_interrupted" },
    });
    await expect(restartedSession.recoverInterruptedFuelLocationCaptures()).resolves.toBe(0);
    expect(reverse).not.toHaveBeenCalled();
  });

  it("reconciles a committed Fuel purchase whose GPS placeholder was never persisted", async () => {
    const records = new DexieRecordRepository();
    const purchaseId = "feature:business-expenses:fuel:123e4567-e89b-42d3-a456-426614174053";
    await records.put({
      id: purchaseId, schemaVersion: 1,
      createdAt: "2026-11-14T20:00:00.000Z", updatedAt: "2026-11-14T20:00:00.000Z",
      source: "web", revision: 1,
      data: {
        schemaVersion: 1, kind: "fuel_purchase", id: purchaseId, revision: 1,
        businessDate: "2026-11-15", occurredAt: "2026-11-14T20:00:00.000Z",
        vehicleId: "vehicle-1", odometerKm: 12345, pricePaisePerKg: 8250,
        amountPaise: 82500, partialRefill: false,
      },
    });
    const queue = new TimelineEnrichmentQueue(
      records, { run: operation => operation() }, { provider: "geoapify", reverse: vi.fn(async () => "must not run") },
    );
    const eventId = "fuel:" + purchaseId;
    await expect(queue.recoverInterruptedFuelLocationCaptures()).resolves.toBe(1);
    expect(await records.get("timeline-enrichment:" + eventId)).toMatchObject({
      revision: 1,
      data: {
        eventId, status: "capture_unavailable", captureStatus: "unavailable",
        captureReason: "capture_interrupted_before_placeholder",
        capturePolicyVersion: "fuel-submit-fix-v1",
      },
    });
    await expect(queue.recoverInterruptedFuelLocationCaptures()).resolves.toBe(0);
  });


  it("preserves pending native Fuel GPS work across WebView restart", async () => {
    const records = new DexieRecordRepository();
    const eventId = "fuel:feature:business-expenses:fuel:123e4567-e89b-42d3-a456-426614174060";
    const first = new TimelineEnrichmentQueue(records, { run: operation => operation() },
      { provider: "geoapify", reverse: vi.fn(async () => undefined) });
    await first.beginFuelLocationCapture(eventId);
    const restarted = new TimelineEnrichmentQueue(new DexieRecordRepository(), { run: operation => operation() },
      { provider: "geoapify", reverse: vi.fn(async () => undefined) });
    await expect(restarted.recoverInterruptedFuelLocationCaptures(true)).resolves.toBe(0);
    expect(await records.get("timeline-enrichment:" + eventId)).toMatchObject({
      revision: 1, data: { status: "capture_pending", captureStatus: "pending" },
    });
  });

  it("reconciles a purchase without a placeholder into resumable native GPS work", async () => {
    const records = new DexieRecordRepository();
    const purchaseId = "feature:business-expenses:fuel:123e4567-e89b-42d3-a456-426614174061";
    await records.put({
      id: purchaseId, schemaVersion: 1, createdAt: "2026-11-14T20:00:00.000Z",
      updatedAt: "2026-11-14T20:00:00.000Z", source: "web", revision: 1,
      data: { schemaVersion: 1, kind: "fuel_purchase", id: purchaseId, revision: 1,
        businessDate: "2026-11-15", occurredAt: "2026-11-14T20:00:00.000Z",
        vehicleId: "vehicle-1", odometerKm: 12345, pricePaisePerKg: 8250,
        amountPaise: 82500, partialRefill: false },
    });
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() },
      { provider: "geoapify", reverse: vi.fn(async () => undefined) });
    const eventId = "fuel:" + purchaseId;
    await expect(queue.recoverInterruptedFuelLocationCaptures(true)).resolves.toBe(1);
    expect(await records.get("timeline-enrichment:" + eventId)).toMatchObject({
      revision: 1, data: { status: "capture_pending", captureStatus: "pending" },
    });
  });

  it("retries a failed Fuel GPS capture under the same evidence identity without duplicating the purchase", async () => {
    const records = new DexieRecordRepository();
    const purchaseId = "feature:business-expenses:fuel:123e4567-e89b-42d3-a456-426614174054";
    const eventId = "fuel:" + purchaseId;
    await records.put({
      id: purchaseId, schemaVersion: 1,
      createdAt: "2026-11-14T20:00:00.000Z", updatedAt: "2026-11-14T20:00:00.000Z",
      source: "web", revision: 1,
      data: {
        schemaVersion: 1, kind: "fuel_purchase", id: purchaseId, revision: 1,
        businessDate: "2026-11-15", occurredAt: "2026-11-14T20:00:00.000Z",
        vehicleId: "vehicle-1", odometerKm: 12345, pricePaisePerKg: 8250,
        amountPaise: 82500, partialRefill: false,
      },
    });
    const reverse = vi.fn(async () => "must not run");
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() }, { provider: "geoapify", reverse });
    await queue.recordFuelLocationCapture({
      eventId, captureTiming: "submission_event",
      outcome: { status: "permission_denied", reason: "permission_denied" },
    });
    expect(await queue.fuelLocationCaptureStatus(eventId)).toBe("permission_denied");
    const retryClaims = await Promise.all([
      queue.prepareFuelLocationCaptureRetry(eventId),
      queue.prepareFuelLocationCaptureRetry(eventId),
    ]);
    expect(retryClaims.sort()).toEqual([false, true]);
    expect(await records.get("timeline-enrichment:" + eventId)).toMatchObject({
      revision: 2,
      data: {
        status: "capture_pending", captureStatus: "pending", captureRetryCount: 1,
        previousCaptureStatus: "permission_denied", previousCaptureReason: "permission_denied",
      },
    });
    await expect(queue.prepareFuelLocationCaptureRetry(eventId)).resolves.toBe(false);
    await queue.recordFuelLocationCapture({
      eventId, captureTiming: "late",
      outcome: {
        status: "captured", latitude: 19.076, longitude: 72.8777,
        accuracyMeters: 8, fixAt: "2026-11-14T20:00:20.000Z", gpsProvider: "device",
      },
    });
    const evidence = await records.get("timeline-enrichment:" + eventId);
    expect(evidence).toMatchObject({
      revision: 3,
      data: {
        status: "pending", captureStatus: "captured", captureRetryCount: 1,
        previousCaptureStatus: "permission_denied",
        latitude: 19.076, longitude: 72.8777, fixAt: "2026-11-14T20:00:20.000Z",
      },
    });
    await queue.recordFuelLocationCapture({
      eventId, captureTiming: "late",
      outcome: { status: "timeout", reason: "late_duplicate_callback" },
    });
    expect(await records.get("timeline-enrichment:" + eventId)).toEqual(evidence);
    expect(await records.get(purchaseId)).toMatchObject({
      revision: 1,
      data: { kind: "fuel_purchase", amountPaise: 82500, odometerKm: 12345 },
    });
    expect(reverse).not.toHaveBeenCalled();
  });

  it("records denied or timed-out Fuel GPS capture without creating geocoder work", async () => {
    const records = new DexieRecordRepository();
    const reverse = vi.fn(async () => "must not run");
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() }, { provider: "geoapify", reverse });
    const eventId = "fuel:feature:business-expenses:fuel:123e4567-e89b-42d3-a456-426614174051";
    await queue.recordFuelLocationCapture({
      eventId, captureTiming: "submission_event",
      outcome: { status: "permission_denied", reason: "permission_denied" },
    });
    expect(await records.get("timeline-enrichment:" + eventId)).toMatchObject({
      data: {
        eventId, status: "capture_unavailable", captureStatus: "permission_denied",
        captureTiming: "submission_event", captureReason: "permission_denied",
      },
    });
    await queue.drain();
    expect(reverse).not.toHaveBeenCalled();
    expect(await queue.locations([eventId])).toMatchObject({
      [eventId]: { status: "unavailable" },
    });
    expect(await queue.nextWakeAt()).toBeUndefined();
  });


});
