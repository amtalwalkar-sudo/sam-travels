import { describe, expect, it } from "vitest";
import type { DriverTransitionCommand, DriverWorkflowState } from "../packages/core/src/commands";
import { classifyOperationalCommandV1, type KnownOperationalCommandV1 } from "../packages/domain/src/operational-truth";
import { transitionTarget } from "../packages/domain/src/driver-workflow";
import { operationalDateAt } from "../packages/domain/src/work-driver-context";
import { isOperationalBoundaryPending, nextOperationalBoundaryAt } from "../packages/domain/src/driver-workflow";
import operationalTruth from "../contracts/operational-truth-v1.json";

const baseCommand = (overrides: Partial<DriverTransitionCommand> = {}): DriverTransitionCommand => ({
  schemaVersion: 1,
  commandId: "command-1",
  eventId: "event-1",
  eventType: "trip_create",
  originSurface: "pwa",
  transitionAt: "2026-11-08T10:00:00.000Z",
  expectedPriorState: "shift_active",
  expectedRevision: 5,
  idempotencyKey: "idem-1",
  workflowVersion: 2,
  ...overrides,
});

describe("Operational Truth shared conformance contract", () => {
  it("matches the shared trip lifecycle transition matrix", () => {
    const rows = operationalTruth.tripTransitions as readonly { id: string; from: string; event: string; expected: string | null }[];
    for (const row of rows) {
      expect(transitionTarget(row.from as DriverWorkflowState, row.event as DriverTransitionCommand["eventType"]), row.id)
        .toBe(row.expected);
    }
  });

  it("matches the shared 04:00 Asia/Kolkata operational-date boundary fixtures", () => {
    const rows = operationalTruth.operationalDateCases as readonly {
      id: string; instant: string; expected: string;
    }[];
    for (const row of rows) {
      expect(operationalDateAt(row.instant), row.id).toBe(row.expected);
    }
  });

  it("matches the shared next 04:00 Asia/Kolkata boundary fixtures", () => {
    const rows = operationalTruth.operationalBoundaryCases as readonly {
      id: string; shiftStartedAt: string; expected: string;
    }[];
    for (const row of rows) {
      expect(nextOperationalBoundaryAt(row.shiftStartedAt), row.id).toBe(row.expected);
    }
  });

  it("keeps the same 04:00 boundary identity across forward and backward wall-clock corrections", () => {
    const rows = operationalTruth.clockChangeCases as readonly {
      id: string; shiftStartedAt: string; now: string; expectedBoundary: string;
      expectedPending: boolean; expectedOperationalDate: string;
    }[];
    for (const row of rows) {
      expect(nextOperationalBoundaryAt(row.shiftStartedAt), row.id).toBe(row.expectedBoundary);
      expect(isOperationalBoundaryPending(row.shiftStartedAt, Date.parse(row.now)), row.id).toBe(row.expectedPending);
      expect(operationalDateAt(row.now), row.id).toBe(row.expectedOperationalDate);
    }
  });

  it("classifies offline command replay and conflict cases without last-write-wins", () => {
    const rows = operationalTruth.syncConflictCases as readonly {
      id: string; expected: string; expectedRevision?: number; currentRevision?: number;
    }[];
    for (const row of rows) {
      const incoming = baseCommand();
      let known: KnownOperationalCommandV1[] = [];
      let currentRevision = 5;
      let currentState: DriverWorkflowState = "shift_active";
      if (row.id === "same-event-same-payload") {
        known = [{ command: incoming, status: "recorded" }];
      } else if (row.id === "same-event-different-payload") {
        known = [{ command: baseCommand({ transitionAt: "2026-11-08T10:01:00.000Z" }), status: "recorded" }];
      } else if (row.id === "reused-command-id") {
        known = [{ command: baseCommand({ eventId: "event-other", commandId: incoming.commandId }), status: "recorded" }];
      } else if (row.id === "reused-idempotency-key") {
        known = [{ command: baseCommand({ eventId: "event-other", commandId: "command-other" }), status: "recorded" }];
      } else if (row.id === "stale-expected-revision" || row.id === "future-expected-revision") {
        incoming.expectedRevision = row.expectedRevision ?? -1;
        currentRevision = row.currentRevision ?? 5;
      } else if (row.id === "two-distinct-commands-same-base") {
        known = [{ command: baseCommand({ eventId: "event-other", commandId: "command-other", idempotencyKey: "idem-other" }), status: "pending_location" }];
      }
      const actual = classifyOperationalCommandV1({ incoming, known, currentRevision, currentState });
      expect(actual, row.id).toBe(row.expected);
    }
  });

  it("treats payloads with different object key order as the same event replay", () => {
    const incoming = baseCommand();
    const reordered = Object.fromEntries(Object.entries(incoming).reverse()) as DriverTransitionCommand;
    expect(classifyOperationalCommandV1({
      incoming, known: [{ command: reordered, status: "recorded" }],
      currentRevision: 6, currentState: "going_to_pickup",
    })).toBe("idempotent_replay");
  });

  it("never resolves a competing command by timestamp", () => {
    expect(operationalTruth.policy.lastWriteWins).toBe(false);
    expect(operationalTruth.policy.unresolvedConflictProjection).toBe("needs_attention");
  });
});
