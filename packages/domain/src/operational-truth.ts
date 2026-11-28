import type { DriverTransitionCommand, DriverWorkflowState } from "../../core/src/commands";

export type OperationalCommandIdentityV1 = Pick<
  DriverTransitionCommand,
  "eventId" | "commandId" | "idempotencyKey" | "expectedRevision" | "expectedPriorState"
>;

export type KnownOperationalCommandV1 = Readonly<{
  command: DriverTransitionCommand;
  status?: string;
  reason?: string;
}>;

export type OperationalCommandDecisionV1 =
  | "accept"
  | "idempotent_replay"
  | "identity_conflict"
  | "stale_revision"
  | "competing_revision_conflict";

/** Canonical JSON makes payload identity independent of object key insertion order. */
export function canonicalOperationalPayloadV1(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "undefined";
  if (Array.isArray(value)) return "[" + value.map(canonicalOperationalPayloadV1).join(",") + "]";
  const row = value as Record<string, unknown>;
  return "{" + Object.keys(row).sort().map(key =>
    JSON.stringify(key) + ":" + canonicalOperationalPayloadV1(row[key])
  ).join(",") + "}";
}

/**
 * Classifies an incoming offline command before it is accepted into a local event stream.
 * It deliberately never chooses a winner by wall-clock timestamp (no last-write-wins).
 */
export function classifyOperationalCommandV1(input: Readonly<{
  incoming: DriverTransitionCommand;
  known: readonly KnownOperationalCommandV1[];
  currentRevision: number;
  currentState: DriverWorkflowState;
}>): OperationalCommandDecisionV1 {
  const { incoming, known, currentRevision, currentState } = input;
  const sameEvent = known.find(item => item.command.eventId === incoming.eventId);
  if (sameEvent) {
    return canonicalOperationalPayloadV1(sameEvent.command) === canonicalOperationalPayloadV1(incoming)
      ? "idempotent_replay"
      : "identity_conflict";
  }
  if (known.some(item =>
    item.command.commandId === incoming.commandId ||
    item.command.idempotencyKey === incoming.idempotencyKey
  )) return "identity_conflict";
  if (incoming.expectedRevision !== currentRevision || incoming.expectedPriorState !== currentState) {
    return "stale_revision";
  }
  if (known.some(item =>
    item.command.expectedRevision === incoming.expectedRevision &&
    (item.status === "pending_location" ||
      (item.status === "needs_attention" && item.reason !== "gps_recovery_window_expired"))
  )) return "competing_revision_conflict";
  return "accept";
}
