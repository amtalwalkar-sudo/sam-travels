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

function assertMatchingReceipt(
  receipt: RecordEnvelope<ConsumerReceiptV1>,
  expected: ConsumerReceiptV1,
): void {
  const actual = receipt.data;
  if (actual.schemaVersion !== 1 || actual.integrationId !== expected.integrationId ||
      actual.consumerFeatureId !== expected.consumerFeatureId || actual.eventId !== expected.eventId ||
      actual.payloadFingerprint !== expected.payloadFingerprint) {
    throw new Error("integration_consumer_receipt_identity_conflict:" + expected.eventId);
  }
}

/**
 * Durable at-least-once consumer fence. Consumer effects must themselves be
 * idempotent because a process can stop after applying them but before this
 * receipt commits. Once the receipt exists, a producer replay after its own
 * acknowledgement crash is a no-op and cannot reapply those effects.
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
  const expected: ConsumerReceiptV1 = {
    schemaVersion: 1,
    integrationId,
    consumerFeatureId,
    eventId: event.eventId,
    payloadFingerprint: JSON.stringify(event),
  };
  const existing = await input.records.get<ConsumerReceiptV1>(id);
  if (existing) {
    assertMatchingReceipt(existing, expected);
    return "already_processed";
  }

  await input.consume();
  const receipt: RecordEnvelope<ConsumerReceiptV1> = {
    id,
    schemaVersion: 1,
    createdAt: event.committedAt,
    updatedAt: event.committedAt,
    source: "integration",
    revision: 1,
    data: expected,
  };
  const inserted = await input.records.compareAndSet(id, null, receipt);
  if (inserted) return "processed";

  const winner = await input.records.get<ConsumerReceiptV1>(id);
  if (!winner) throw new Error("integration_consumer_receipt_commit_lost:" + event.eventId);
  assertMatchingReceipt(winner, expected);
  return "already_processed";
}
