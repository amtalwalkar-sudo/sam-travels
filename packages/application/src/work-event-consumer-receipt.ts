import type { AtomicRecordRepository } from "../../core/src/repositories";
import type { RecordEnvelope } from "../../core/src/types";
import type { DriverEvent } from "../../domain/src/driver-workflow";

type ConsumerReceiptV1 = Readonly<{
  schemaVersion: 1;
  integrationId: string;
  consumerFeatureId: string;
  eventId: string;
  payloadFingerprint: string;
}>;

type ConsumerReceiptV2 = Readonly<{
  schemaVersion: 2;
  integrationId: string;
  consumerFeatureId: string;
  eventId: string;
  payloadFingerprint: string;
  status: "processing" | "retryable" | "completed";
  leaseExpiresAt: string;
}>;

function assertMatchingReceipt(
  receipt: RecordEnvelope<ConsumerReceiptV1 | ConsumerReceiptV2>,
  expected: Pick<ConsumerReceiptV1, "integrationId" | "consumerFeatureId" | "eventId" | "payloadFingerprint">,
): void {
  const actual = receipt.data;
  if ((actual.schemaVersion !== 1 && actual.schemaVersion !== 2) ||
      actual.integrationId !== expected.integrationId ||
      actual.consumerFeatureId !== expected.consumerFeatureId ||
      actual.eventId !== expected.eventId ||
      actual.payloadFingerprint !== expected.payloadFingerprint) {
    throw new Error("integration_consumer_receipt_identity_conflict:" + expected.eventId);
  }
}

/**
 * Durable at-least-once consumer fence. A CAS-backed in-progress receipt is
 * acquired before effects run, so simultaneous receivers cannot both execute
 * them. A bounded lease lets a later replay recover after process death.
 * Consumer effects must still be idempotent across a crash after a partial
 * effect and before the completed receipt commits.
 */
export async function consumeDriverEventOnce(input: {
  records: Pick<AtomicRecordRepository, "get" | "compareAndSet">;
  integrationId: string;
  consumerFeatureId: string;
  event: DriverEvent;
  consume: () => Promise<void>;
}): Promise<"processed" | "already_processed"> {
  const { event, integrationId, consumerFeatureId } = input;
  if (!event.eventId || !Number.isSafeInteger(event.revision) || event.revision < 1) {
    throw new Error("integration_consumer_event_invalid");
  }
  const id = "integration-receipt:" + integrationId + ":" + encodeURIComponent(event.eventId);
  const identity = {
    integrationId,
    consumerFeatureId,
    eventId: event.eventId,
    payloadFingerprint: JSON.stringify(event),
  };
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const leaseExpiresAt = new Date(now + 30_000).toISOString();
  const existing = await input.records.get<ConsumerReceiptV1 | ConsumerReceiptV2>(id);

  if (existing) {
    assertMatchingReceipt(existing, identity);
    if (existing.data.schemaVersion === 1 || existing.data.status === "completed") {
      return "already_processed";
    }
    if (existing.data.status === "processing" &&
        Date.parse(existing.data.leaseExpiresAt) > now) {
      throw new Error("integration_consumer_delivery_in_progress:" + event.eventId);
    }
  }

  const claim: RecordEnvelope<ConsumerReceiptV2> = {
    id,
    schemaVersion: 1,
    createdAt: existing?.createdAt ?? event.committedAt,
    updatedAt: nowIso,
    source: "integration",
    revision: (existing?.revision ?? 0) + 1,
    data: { schemaVersion: 2, ...identity, status: "processing", leaseExpiresAt },
  };
  const acquired = await input.records.compareAndSet(id, existing?.revision ?? null, claim);
  if (!acquired) {
    const winner = await input.records.get<ConsumerReceiptV1 | ConsumerReceiptV2>(id);
    if (!winner) throw new Error("integration_consumer_receipt_claim_lost:" + event.eventId);
    assertMatchingReceipt(winner, identity);
    if (winner.data.schemaVersion === 1 || winner.data.status === "completed") {
      return "already_processed";
    }
    throw new Error("integration_consumer_delivery_in_progress:" + event.eventId);
  }

  try {
    await input.consume();
  } catch (error) {
    const retryable: RecordEnvelope<ConsumerReceiptV2> = {
      ...claim,
      updatedAt: new Date().toISOString(),
      revision: claim.revision + 1,
      data: { ...claim.data, status: "retryable" },
    };
    await input.records.compareAndSet(id, claim.revision, retryable);
    throw error;
  }

  const completed: RecordEnvelope<ConsumerReceiptV2> = {
    ...claim,
    updatedAt: new Date().toISOString(),
    revision: claim.revision + 1,
    data: { ...claim.data, status: "completed" },
  };
  const committed = await input.records.compareAndSet(id, claim.revision, completed);
  if (committed) return "processed";

  const winner = await input.records.get<ConsumerReceiptV1 | ConsumerReceiptV2>(id);
  if (!winner) throw new Error("integration_consumer_receipt_commit_lost:" + event.eventId);
  assertMatchingReceipt(winner, identity);
  if (winner.data.schemaVersion === 1 || winner.data.status === "completed") {
    return "already_processed";
  }
  throw new Error("integration_consumer_receipt_commit_lost:" + event.eventId);
}
