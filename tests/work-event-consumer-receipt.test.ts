import { describe, expect, it } from "vitest";
import { consumeDriverEventOnce } from "../packages/application/src/work-event-consumer-receipt";
import type { RecordEnvelope } from "../packages/core/src/types";
import type { DriverEvent } from "../packages/domain/src/driver-workflow";

function event(): DriverEvent {
  const at = "2026-11-29T10:00:00.000Z";
  return {
    eventId: "event-receipt-1",
    revision: 1,
    committedAt: at,
    command: {
      schemaVersion: 1, commandId: "event-receipt-1", eventId: "event-receipt-1",
      eventType: "trip_start", originSurface: "pwa", transitionAt: at,
      expectedPriorState: "shift_active", expectedRevision: 0, idempotencyKey: "event-receipt-1",
    },
    gps: { latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 8, fixAt: at, provider: "test" },
  } as DriverEvent;
}

function records() {
  const values = new Map<string, RecordEnvelope<unknown>>();
  return {
    values,
    repository: {
      get: async <T>(id: string) => values.get(id) as RecordEnvelope<T> | undefined,
      compareAndSet: async <T>(id: string, expected: number | null, next: RecordEnvelope<T>) => {
        const current = values.get(id);
        if ((current?.revision ?? null) !== expected) return false;
        values.set(id, next as RecordEnvelope<unknown>);
        return true;
      },
    },
  };
}

describe("durable Work integration consumer receipt", () => {
  it("does not reapply a successful consumer when producer acknowledgement is lost and replayed", async () => {
    const store = records();
    let effects = 0;
    const input = {
      records: store.repository,
      integrationId: "logbook.work-driver-events.v1",
      consumerFeatureId: "logbook",
      event: event(),
      consume: async () => { effects += 1; },
    };
    expect(await consumeDriverEventOnce(input)).toBe("processed");
    // Simulates a producer crash after consumer success and receipt commit but
    // before markEventDelivered; a new process retries the same immutable event.
    expect(await consumeDriverEventOnce(input)).toBe("already_processed");
    expect(effects).toBe(1);
    expect(store.values.size).toBe(1);
  });

  it("fails closed if an event ID is reused with a different payload", async () => {
    const store = records();
    const first = event();
    await consumeDriverEventOnce({
      records: store.repository, integrationId: "logbook.work-driver-events.v1",
      consumerFeatureId: "logbook", event: first, consume: async () => undefined,
    });
    const changed = { ...first, committedAt: "2026-11-29T10:01:00.000Z" };
    await expect(consumeDriverEventOnce({
      records: store.repository, integrationId: "logbook.work-driver-events.v1",
      consumerFeatureId: "logbook", event: changed, consume: async () => undefined,
    })).rejects.toThrow("integration_consumer_receipt_identity_conflict:event-receipt-1");
  });
  it("does not commit a consumer receipt when a downstream effect fails, and permits safe retry", async () => {
    const store = records();
    let attempts = 0;
    const input = {
      records: store.repository,
      integrationId: "logbook.work-driver-events.v1",
      consumerFeatureId: "logbook",
      event: event(),
      consume: async () => {
        attempts += 1;
        if (attempts === 1) throw new Error("consumer_effect_interrupted");
      },
    };

    await expect(consumeDriverEventOnce(input)).rejects.toThrow("consumer_effect_interrupted");
    expect(store.values.size).toBe(1);
    expect([...store.values.values()][0]?.data).toMatchObject({ status: "retryable" });

    expect(await consumeDriverEventOnce(input)).toBe("processed");
    expect(attempts).toBe(2);
    expect(store.values.size).toBe(1);
    expect(await consumeDriverEventOnce(input)).toBe("already_processed");
    expect(attempts).toBe(2);
  });

  it("claims a receiver event before effects so simultaneous duplicate deliveries cannot run them twice", async () => {
    const store = records();
    let effects = 0;
    let entered!: () => void;
    let release!: () => void;
    const effectEntered = new Promise<void>(resolve => { entered = resolve; });
    const effectGate = new Promise<void>(resolve => { release = resolve; });
    const input = {
      records: store.repository,
      integrationId: "logbook.work-driver-events.v1",
      consumerFeatureId: "logbook",
      event: event(),
      consume: async () => {
        effects += 1;
        entered();
        await effectGate;
      },
    };

    const first = consumeDriverEventOnce(input);
    await effectEntered;
    await expect(consumeDriverEventOnce(input)).rejects.toThrow(
      "integration_consumer_delivery_in_progress:event-receipt-1",
    );
    expect(effects).toBe(1);
    release();
    expect(await first).toBe("processed");
    expect(await consumeDriverEventOnce(input)).toBe("already_processed");
    expect(effects).toBe(1);
    expect([...store.values.values()][0]?.data).toMatchObject({ status: "completed" });
  });


  it("reclaims an abandoned processing receipt after its lease expires", async () => {
    const store = records();
    const original = event();
    const id = "integration-receipt:logbook.work-driver-events.v1:" + encodeURIComponent(original.eventId);
    store.values.set(id, {
      id,
      schemaVersion: 1,
      createdAt: original.committedAt,
      updatedAt: "2026-12-10T00:00:00.000Z",
      source: "integration",
      revision: 4,
      data: {
        schemaVersion: 2,
        integrationId: "logbook.work-driver-events.v1",
        consumerFeatureId: "logbook",
        eventId: original.eventId,
        payloadFingerprint: JSON.stringify(original),
        status: "processing",
        leaseExpiresAt: "2026-12-10T00:00:30.000Z",
      },
    } as RecordEnvelope<unknown>);
    let effects = 0;

    expect(await consumeDriverEventOnce({
      records: store.repository,
      integrationId: "logbook.work-driver-events.v1",
      consumerFeatureId: "logbook",
      event: original,
      consume: async () => { effects += 1; },
    })).toBe("processed");

    expect(effects).toBe(1);
    expect(store.values.get(id)).toMatchObject({
      revision: 6,
      data: { schemaVersion: 2, status: "completed" },
    });
  });

});
