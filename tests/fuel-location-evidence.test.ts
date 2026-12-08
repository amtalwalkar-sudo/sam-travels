import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimelineEnrichmentQueue } from "../packages/features/timeline";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { DexieRecordRepository } from "../packages/storage-browser/src";
import type { DriverEvent } from "../packages/domain/src/driver-workflow";

function event(eventId: string, eventType: string = "trip_create"): DriverEvent {
  return {
    eventId,
    command: { eventType, transitionAt: "2026-11-08T03:00:00.000Z" },
    gps: { latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 8,
      fixAt: "2026-11-08T03:00:00.000Z", provider: "gps" },
    committedAt: "2026-11-08T03:00:00.000Z", revision: 1,
  } as unknown as DriverEvent;
}

describe("Fuel GPS evidence lifecycle", () => {
  beforeEach(async () => { await browserDatabase.delete(); await browserDatabase.open(); });
  afterEach(async () => { await browserDatabase.delete(); });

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


  it("commits the Fuel capture result and evidence sidecar as one atomic batch", async () => {
    const records = new DexieRecordRepository();
    const transitionAt = "2026-11-14T20:00:00.000Z";
    const purchaseId = "feature:business-expenses:fuel:123e4567-e89b-42d3-a456-426614174061";
    const eventId = "fuel:" + purchaseId;
    await records.put({
      id: purchaseId, schemaVersion: 1, createdAt: transitionAt, updatedAt: transitionAt,
      source: "web", revision: 1,
      data: { schemaVersion: 1, kind: "fuel_purchase", id: purchaseId, revision: 1,
        businessDate: "2026-11-15", occurredAt: transitionAt, vehicleId: "vehicle-1",
        odometerKm: 12345, pricePaisePerKg: 8250, amountPaise: 82500, partialRefill: false },
    });
    const queue = new TimelineEnrichmentQueue(
      records, { run: operation => operation() }, { provider: "geoapify", reverse: vi.fn(async () => undefined) },
      () => Date.parse("2026-11-14T20:00:02.000Z"),
    );
    await queue.beginFuelLocationCapture(eventId);
    const batch = vi.spyOn(records, "compareAndSetMany").mockImplementation(async () => false);
    const input = {
      eventId, captureTiming: "submission_event" as const,
      outcome: { status: "captured" as const, latitude: 19.076, longitude: 72.8777,
        accuracyMeters: 12.5, fixAt: "2026-11-14T20:00:02.000Z", gpsProvider: "device" as const },
    };
    await expect(queue.recordFuelLocationCapture(input)).rejects.toThrow("fuel_location_evidence_revision_conflict");
    expect(batch).toHaveBeenCalledTimes(1);
    expect(batch.mock.calls[0][0].map(item => item.id).sort()).toEqual([
      "location-evidence:fuel_entry:" + eventId, "timeline-enrichment:" + eventId,
    ].sort());
    expect(await records.get("timeline-enrichment:" + eventId)).toMatchObject({
      data: { captureStatus: "pending" },
    });
    expect(await records.get("location-evidence:fuel_entry:" + eventId)).toMatchObject({
      data: { status: "pending" },
    });
    batch.mockRestore();
    await queue.recordFuelLocationCapture(input);
    expect(await records.get("timeline-enrichment:" + eventId)).toMatchObject({
      data: { captureStatus: "captured" },
    });
    expect(await records.get("location-evidence:fuel_entry:" + eventId)).toMatchObject({
      data: { status: "verified" },
    });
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


  it("does not create GPS evidence for historical imported Fuel purchases", async () => {
    const records = new DexieRecordRepository();
    const purchaseId = "feature:business-expenses:fuel:123e4567-e89b-42d3-a456-426614174099";
    await records.put({
      id: purchaseId, schemaVersion: 1,
      createdAt: "2024-01-01T20:00:00.000Z", updatedAt: "2024-01-01T20:00:00.000Z",
      source: "import", revision: 1,
      data: {
        schemaVersion: 1, kind: "fuel_purchase", id: purchaseId, revision: 1,
        businessDate: "2024-01-02", occurredAt: "2024-01-01T20:00:00.000Z",
        vehicleId: "vehicle-1", odometerKm: 12345, pricePaisePerKg: 8250,
        amountPaise: 82500, partialRefill: false,
      },
    });
    const queue = new TimelineEnrichmentQueue(
      records, { run: operation => operation() },
      { provider: "geoapify", reverse: vi.fn(async () => "must not run") },
    );
    await expect(queue.recoverInterruptedFuelLocationCaptures()).resolves.toBe(0);
    expect(await records.get("timeline-enrichment:fuel:" + purchaseId)).toBeUndefined();
    expect(await records.get("location-evidence:fuel_entry:fuel:" + purchaseId)).toBeUndefined();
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
        capturePolicyVersion: "location-evidence.v1",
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
    const queue = new TimelineEnrichmentQueue(records, { run: operation => operation() }, { provider: "geoapify", reverse }, () => Date.parse("2026-11-14T20:00:20.000Z"));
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
    expect(await records.get("location-evidence:fuel_entry:" + eventId)).toMatchObject({
      data: { status: "verified", subjectType: "fuel_entry", subjectId: eventId,
        gps: { latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 8 } },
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
    expect(await records.get("location-evidence:fuel_entry:" + eventId)).toMatchObject({
      data: { status: "failed", reason: "permission_denied" },
    });
    await queue.drain();
    expect(reverse).not.toHaveBeenCalled();
    expect(await queue.locations([eventId])).toMatchObject({
      [eventId]: { status: "unavailable" },
    });
    expect(await queue.nextWakeAt()).toBeUndefined();
  });


});
